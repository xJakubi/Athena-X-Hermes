"""Azure AI Foundry image provider against a fake ``/openai/v1`` server: no test here reaches Azure."""

from __future__ import annotations

import base64
import importlib
import json
import logging
import threading
from pathlib import Path

import pytest

from tests._fixtures.azure_images import B64, KEY, FakeAzure, data_url, error, ok, png, sse

azure = importlib.import_module("plugins.image_gen.azure-foundry")


@pytest.fixture
def server():
    fake = FakeAzure()
    yield fake
    fake.httpd.shutdown()


@pytest.fixture
def home(tmp_path, monkeypatch):
    monkeypatch.setenv("HERMES_HOME", str(tmp_path))
    for name in ("AZURE_FOUNDRY_IMAGE_API_KEY", "AZURE_FOUNDRY_API_KEY", "AZURE_FOUNDRY_BASE_URL"):
        monkeypatch.delenv(name, raising=False)
    return tmp_path


def configure(home: Path, text: str) -> None:
    (home / "config.yaml").write_text(text, encoding="utf-8")


@pytest.fixture
def provider(home, server, monkeypatch):
    configure(home, f"image_gen:\n  provider: azure-foundry\n  azure-foundry:\n    base_url: {server.url}\n"
                    "    deployments: [my-flare, my-other]\n")
    monkeypatch.setenv("AZURE_FOUNDRY_IMAGE_API_KEY", KEY)
    return azure.AzureFoundryImageGenProvider()


# ── Validation: refused before any request ──────────────────────────────────────────────────────


@pytest.mark.parametrize("options, param, says", [
    ({"prompt": "   "}, "prompt", "Describe the image"),
    ({"prompt": "a" * 32_001}, "prompt", "32,000"),
    ({"n": 0}, "n", "between 1 and 10"),
    ({"n": 11}, "n", "between 1 and 10"),
    ({"n": True}, "n", "whole number"),
    ({"quality": "ultra"}, "quality", "low, medium, high, xhigh, max or auto"),
    ({"size": "big"}, "size", "WIDTHxHEIGHT"),
    ({"size": "1000x1000"}, "size", "multiples of 16"),
    ({"size": "3856x1296"}, "size", "3840"),
    ({"size": "3840x1024"}, "size", "3:1"),
    ({"size": "640x640"}, "size", "655,360"),
    ({"size": "3840x3840"}, "size", "8,294,400"),
    ({"background": "blue"}, "background", "transparent, opaque or auto"),
    ({"output_format": "webp"}, "output_format", "png"),
    ({"background": "transparent", "output_format": "jpeg"}, "background", "jpeg"),
    ({"output_compression": 50}, "output_compression", "jpeg"),
    ({"output_compression": 101, "output_format": "jpeg"}, "output_compression", "between 0 and 100"),
    ({"moderation": "none"}, "moderation", "auto or low"),
    ({"complexity": "auto"}, "complexity", "low, medium or high"),
    ({"partial_images": 4}, "partial_images", "between 0 and 3"),
    ({"partial_images": 1, "n": 2}, "partial_images", "one image"),
    ({"mask": data_url(png())}, "mask", "image to edit"),
])
def test_invalid_options_are_refused_without_a_request(provider, server, options, param, says):
    result = provider.generate(**{"prompt": "a fox", **options})
    assert (result["success"], result["error_type"], result["param"]) == (False, "invalid_argument", param)
    assert says in result["error"]
    assert server.requests == []


@pytest.mark.parametrize("size", ["auto", "1024x1024", "1280x720", "3840x2160", "2160x3840", "1536x512"])
def test_valid_sizes_are_sent_verbatim(provider, server, size):
    assert provider.generate("a fox", size=size)["success"]
    assert server.requests[0]["json"]["size"] == size


# ── Request building ─────────────────────────────────────────────────────────────────────────────


def test_generate_sends_every_option_with_the_api_key_header(provider, server):
    server.reply = lambda request: ok(2)
    result = provider.generate("  a fox  ", model="my-other", n=2, quality="high", size="1280x720", background="opaque",
                               output_format="jpeg", output_compression=40, moderation="low", complexity="medium")
    (request,) = server.requests
    assert request["path"] == "/openai/v1/images/generations"
    assert request["json"] == {
        "model": "my-other", "prompt": "a fox", "n": 2, "quality": "high", "size": "1280x720", "background": "opaque",
        "output_format": "jpeg", "output_compression": 40, "moderation": "low", "complexity": "medium"}
    headers = {name.lower(): value for name, value in request["headers"].items()}
    assert headers["api-key"] == KEY and "authorization" not in headers
    assert result["success"] and len(result["images"]) == 2 and result["image"] == result["images"][0]
    assert all(Path(path).suffix == ".jpg" and Path(path).read_bytes() == png() for path in result["images"])
    assert result["usage"] == {"input_tokens": 3, "output_tokens": 5, "total_tokens": 8}
    assert result["model"] == "my-other" and result["settings"]["complexity"] == "medium"


def test_only_given_options_are_sent_and_the_aspect_sets_the_size(provider, server):
    # ``image_gen.model`` may still hold another provider's id; it never reaches Azure as a deployment.
    assert provider.generate("a fox", aspect_ratio="portrait", model="fal-ai/flux-2")["success"]
    assert server.requests[0]["json"] == {"model": "my-flare", "prompt": "a fox", "n": 1, "size": "1024x1536"}


def test_the_agent_tool_offers_and_forwards_the_declared_controls(provider, server):
    from tools import image_generation_tool
    from tools.registry import registry

    properties = image_generation_tool._build_dynamic_image_schema()["parameters"]["properties"]
    assert {"size", "quality", "background", "output_format", "image_url", "reference_image_urls"} <= set(properties)
    assert not {"complexity", "upscale", "n", "mask"} & set(properties)
    result = json.loads(registry.dispatch("image_generate", {
        "prompt": "a fox", "size": "1280x720", "quality": "low", "background": "opaque", "output_format": "png"}))
    assert result["success"], result
    assert server.requests[0]["json"] == {"model": "my-flare", "prompt": "a fox", "n": 1, "size": "1280x720",
                                          "quality": "low", "background": "opaque", "output_format": "png"}


# ── Editing ──────────────────────────────────────────────────────────────────────────────────────


def test_edit_uploads_images_then_mask_as_multipart(provider, server, tmp_path):
    first, second, mask = png(), png((32, 48), "RGB", fmt="JPEG"), png(color=(0, 0, 0, 0))
    local = tmp_path / "first.png"
    local.write_bytes(first)
    result = provider.generate("add a hat", image_url=str(local), reference_image_urls=[data_url(second, "image/jpeg")],
                               mask=data_url(mask), quality="low", complexity="low", size="auto")
    (request,) = server.requests
    assert request["path"] == "/openai/v1/images/edits"
    sent = request["form"].pop("prompt")
    assert request["form"] == {"model": "my-flare", "n": "1", "size": "auto", "quality": "low", "complexity": "low"}
    # The model is told to fill the hole; what the user typed is what history keeps.
    assert sent.endswith("add a hat") and "painted in completely" in sent and result["prompt"] == "add a hat"
    assert request["files"] == [("image[]", "image/png", first), ("image[]", "image/jpeg", second), ("mask", "image/png", mask)]
    assert result["success"] and result["modality"] == "image" and result["input_images"] == 2


@pytest.mark.parametrize("options, param, says", [
    ({"mask": data_url(png(mode="RGB"))}, "mask", "transparent"),
    ({"mask": data_url(png((32, 32)))}, "mask", "64x64"),
    ({"mask": data_url(png(mode="RGB", fmt="JPEG"))}, "mask", "PNG"),
    ({"reference_image_urls": [data_url(png())] * 16}, "images", "16"),
    ({"reference_image_urls": [data_url(b"not an image")]}, "images", "Image 2"),
    ({"reference_image_urls": [data_url(png(mode="L", fmt="GIF"))]}, "images", "PNG, JPEG or WebP"),
    ({"reference_image_urls": ["C:/missing/nope.png"]}, "images", "Image 2"),
])
def test_bad_edit_inputs_are_refused_without_a_request(provider, server, options, param, says):
    result = provider.generate("add a hat", image_url=data_url(png()), **options)
    assert (result["error_type"], result["param"]) == ("invalid_argument", param), result
    assert says in result["error"]
    assert server.requests == []


# ── Streaming ────────────────────────────────────────────────────────────────────────────────────


@pytest.mark.parametrize("source, prefix", [(None, "image_generation"), (data_url(png()), "image_edit")])
def test_streaming_reports_partials_then_the_final_image(provider, server, source, prefix):
    partial = base64.b64encode(b"partial").decode()
    server.reply = lambda request: (200, {"Content-Type": "text/event-stream"}, sse(
        {"type": f"{prefix}.partial_image", "partial_image_index": 0, "b64_json": partial},
        {"type": f"{prefix}.partial_image", "partial_image_index": 1, "b64_json": partial},
        {"type": f"{prefix}.completed", "b64_json": B64, "size": "1024x1024", "usage": {"total_tokens": 9}}))
    seen = []
    result = provider.generate("a fox", image_url=source, partial_images=2, on_partial=lambda index, b64: seen.append((index, b64)))
    sent = server.requests[0].get("json") or server.requests[0]["form"]
    assert (str(sent["stream"]).lower(), int(sent["partial_images"])) == ("true", 2)
    assert seen == [(0, partial), (1, partial)]
    assert result["success"] and Path(result["image"]).read_bytes() == png() and result["usage"] == {"total_tokens": 9}


def test_stream_error_event_fails_the_request(provider, server):
    server.reply = lambda request: (200, {"Content-Type": "text/event-stream"}, sse(
        {"type": "error", "error": {"message": "The render failed.", "code": "server_error"}}))
    result = provider.generate("a fox", partial_images=1)
    assert not result["success"] and result["error"] == "The render failed."


def test_stream_that_ends_early_fails_the_request(provider, server):
    server.reply = lambda request: (200, {"Content-Type": "text/event-stream"}, sse(
        {"type": "image_generation.partial_image", "partial_image_index": 0, "b64_json": B64}))
    result = provider.generate("a fox", partial_images=1)
    assert (result["success"], result["error_type"]) == (False, "empty_response")


@pytest.mark.parametrize("headers, body, error_type", [
    ({"Content-Type": "text/event-stream", "Content-Length": "9999"}, b"event: image_generation.partial_image\n", "connection_error"),
    ({"Content-Type": "text/event-stream"}, b"data: {broken\n\n", "invalid_response"),
])
def test_a_broken_stream_is_reported_not_raised(provider, server, headers, body, error_type):
    server.reply = lambda request: (200, headers, body)
    result = provider.generate("a fox", partial_images=1)
    assert (result["success"], result["error_type"]) == (False, error_type) and result["error"]


@pytest.mark.parametrize("partial_images", [0, 1])
def test_cancel_returns_while_the_request_is_still_running(provider, server, partial_images):
    release, cancel = threading.Event(), threading.Event()

    def reply(request):
        def chunks():
            cancel.set()  # the user presses Stop once Azure has the request
            release.wait(10)
            yield sse({"type": "image_generation.partial_image", "partial_image_index": 0, "b64_json": B64})
        return 200, {"Content-Type": "text/event-stream" if partial_images else "application/json"}, chunks()

    server.reply = reply
    result = provider.generate("a fox", partial_images=partial_images, is_cancelled=cancel.is_set)
    assert not release.is_set() and (result["success"], result["error_type"]) == (False, "cancelled")
    release.set()


# ── Errors and the key ───────────────────────────────────────────────────────────────────────────


@pytest.mark.parametrize("reply, error_type, says", [
    (error(401, "Access denied due to invalid subscription key"), "auth_failed", "API key"),
    (error(404, "The API deployment for this resource does not exist.", code="DeploymentNotFound"), "deployment_not_found", "my-flare"),
    (error(429, "exceeded the call rate limit", {"Retry-After": "37"}, code="RateLimitReached"), "rate_limited", "37 seconds"),
    (error(400, "Your request was rejected by the safety system.", code="moderation_blocked"), "content_blocked", "safety system"),
    (error(500, "Internal error"), "api_error", "Internal error"),
])
def test_api_errors_are_readable_and_never_retried(provider, server, reply, error_type, says):
    server.reply = lambda request: reply
    result = provider.generate("a fox")
    assert (result["success"], result["error_type"]) == (False, error_type)
    assert says in result["error"]
    assert len(server.requests) == 1  # a silent retry could bill twice


def test_the_key_never_reaches_results_or_logs(provider, server, caplog):
    caplog.set_level(logging.DEBUG)
    server.reply = lambda request: error(400, f"bad header api-key: {KEY}")
    failed = provider.generate("a fox")
    server.reply = lambda request: ok(1)
    outputs = [failed, provider.generate("a fox"), provider.get_settings(), provider.capabilities(), provider.test_connection()]
    assert not failed["success"] and KEY not in json.dumps(outputs) and KEY not in caplog.text


# ── Endpoint, key and deployment settings ────────────────────────────────────────────────────────


@pytest.mark.parametrize("typed, stored", [
    ("https://res.openai.azure.com/", "https://res.openai.azure.com/openai/v1"),
    ("res.services.ai.azure.com", "https://res.services.ai.azure.com/openai/v1"),
    ("https://res.services.ai.azure.com/api/projects/p1", "https://res.services.ai.azure.com/openai/v1"),
    ("https://res.openai.azure.com/openai/v1/images/generations?api-version=preview", "https://res.openai.azure.com/openai/v1"),
    ("https://gateway.example.com/azure/v1/", "https://gateway.example.com/azure/v1"),
])
def test_saved_endpoints_are_normalized(typed, stored):
    plan = azure.AzureFoundryImageGenProvider().plan_settings({"endpoint": typed})
    assert plan.config == {"image_gen.azure-foundry.base_url": stored} and plan.secrets == {}


@pytest.mark.parametrize("changes, says", [
    ({"endpoint": "http://res.openai.azure.com"}, "https"),
    ({"endpoint": "https://"}, "address"),
    ({"endpoint": "https://user:pass@res.openai.azure.com"}, "address"),
    ({"deployments": ["has space"]}, "has space"),
    ({"deployments": []}, "at least one"),
    ({"deployments": ["a1"], "deployment": "b2"}, "b2"),
    ({"api_key": "abc\ndef"}, "API key"),
])
def test_bad_settings_are_refused(home, changes, says):
    with pytest.raises(ValueError, match=says):
        azure.AzureFoundryImageGenProvider().plan_settings(changes)


def test_chat_endpoint_and_key_are_the_fallback(home, monkeypatch):
    provider = azure.AzureFoundryImageGenProvider()
    assert not provider.is_available()
    assert provider.generate("a fox")["error_type"] == "auth_required"
    configure(home, "model:\n  provider: azure-foundry\n  base_url: https://chat.services.ai.azure.com/anthropic\n")
    monkeypatch.setenv("AZURE_FOUNDRY_API_KEY", "chat-key")
    assert provider.is_available()
    assert provider.get_settings() == {
        "endpoint": "https://chat.services.ai.azure.com/openai/v1", "endpoint_source": "chat",
        "deployments": ["gpt-image-2.6-flare"], "deployment": "gpt-image-2.6-flare",
        "api_key_set": True, "api_key_source": "chat"}


def test_image_settings_win_over_the_chat_ones(provider, server, monkeypatch):
    monkeypatch.setenv("AZURE_FOUNDRY_API_KEY", "chat-key")
    monkeypatch.setenv("AZURE_FOUNDRY_BASE_URL", "https://chat.openai.azure.com/openai/v1")
    assert provider.get_settings() == {
        "endpoint": server.url, "endpoint_source": "image", "deployments": ["my-flare", "my-other"],
        "deployment": "my-flare", "api_key_set": True, "api_key_source": "image"}


# ── Connection test ──────────────────────────────────────────────────────────────────────────────


def test_connection_test_is_a_request_azure_refuses_before_generating(provider, server):
    server.reply = lambda request: error(400, "Invalid value: 'connection-test'.", param="quality", code="invalid_value")
    assert provider.test_connection() == {"ok": True, "message": "Connected to my-flare."}
    assert server.requests[0]["json"]["quality"] == "connection-test"


@pytest.mark.parametrize("reply, passed", [
    (error(429, "exceeded the call rate limit", {"Retry-After": "37"}), True),  # past the key and deployment checks
    (error(401, "invalid subscription key"), False),
    (error(404, "deployment does not exist", code="DeploymentNotFound"), False),
    (error(400, "The chatCompletion operation does not work with the specified model"), False),
])
def test_connection_test_outcomes(provider, server, reply, passed):
    server.reply = lambda request: reply
    result = provider.test_connection()
    assert result["ok"] is passed and result["message"]


def test_connection_test_reports_an_unreachable_endpoint(provider, home, server):
    server.httpd.shutdown()
    server.httpd.server_close()
    result = provider.test_connection()
    assert not result["ok"] and result["error_type"] == "connection_error"
