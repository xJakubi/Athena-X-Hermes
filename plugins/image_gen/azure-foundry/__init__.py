"""Azure AI Foundry image generation and editing (gpt-image deployments on the ``/openai/v1`` surface).

Endpoint: ``image_gen.azure-foundry.base_url`` → the chat ``azure-foundry`` endpoint. Key:
``AZURE_FOUNDRY_IMAGE_API_KEY`` → ``AZURE_FOUNDRY_API_KEY``. Deployments: ``image_gen.azure-foundry.deployments``,
default ``.model``. :data:`OPTIONS` holds what a live gpt-image-2.6-flare deployment accepted when each value was
sent: no webp, gif or svg output, no ``input_fidelity``. Its error texts are not a reliable list (the one for
``quality`` omits xhigh and max, which work)."""

from __future__ import annotations

import io
import queue
import re
import threading
from dataclasses import dataclass, field
from typing import Any, Callable, Iterator, Optional
from urllib.parse import urlsplit

from agent.image_gen_provider import (
    DEFAULT_ASPECT_RATIO, ImageSettingsPlan, resolve_aspect_ratio, save_b64_image, success_response)
from agent.memory_provider import spawn_context_thread
from agent.secret_scope import get_secret_str
from plugins.image_gen._common import (
    OPENAI_SIZES, StaticImageGenProvider, collect_source_images, error_factory, import_openai, load_image_bytes,
    load_image_gen_config, openai_importable, record_token_usage, size_for)

PROVIDER = "azure-foundry"
IMAGE_KEY_ENV = "AZURE_FOUNDRY_IMAGE_API_KEY"
CHAT_KEY_ENV = "AZURE_FOUNDRY_API_KEY"
DEFAULT_DEPLOYMENT = "gpt-image-2.6-flare"

OPTIONS: dict[str, Any] = {
    "max_prompt_chars": 32_000,
    "max_images": 10,
    "max_input_images": 16,
    "max_input_bytes": 50 * 1024 * 1024,
    "input_formats": ["png", "jpeg", "webp"],
    "mask": True,
    "sizes": ["auto", *OPENAI_SIZES.values()],
    "size_rules": {
        "multiple_of": 16, "max_edge": 3840, "max_ratio": 3, "min_pixels": 655_360, "max_pixels": 8_294_400},
    "qualities": ["low", "medium", "high", "xhigh", "max", "auto"],
    "backgrounds": ["transparent", "opaque", "auto"],
    "transparent_formats": ["png"],
    "output_formats": ["png", "jpeg"],
    "compression_formats": ["jpeg"],
    "moderations": ["auto", "low"],
    "complexities": ["low", "medium", "high"],
    "max_partial_images": 3,
    "max_streamed_images": 1,
}
# Request field → the option list its value must come from.
_CHOICES = {"quality": "qualities", "background": "backgrounds", "output_format": "output_formats",
            "moderation": "moderations", "complexity": "complexities"}
_EXTENSIONS = {"jpeg": "jpg"}
_AZURE_HOSTS = (".openai.azure.com", ".services.ai.azure.com", ".cognitiveservices.azure.com")
_TIMEOUT_S = 600
_CANCEL_POLL_S = 0.25


class InvalidOption(ValueError):
    """A request Azure would refuse, caught before anything is sent. The message is shown to the user."""

    def __init__(self, param: str, message: str) -> None:
        super().__init__(message)
        self.param = param


class Cancelled(Exception):
    pass


@dataclass(frozen=True)
class Connection:
    endpoint: str
    endpoint_source: Optional[str]  # "image" (own setting), "chat" (the chat provider's) or None
    api_key: str = field(repr=False)
    api_key_source: Optional[str]
    deployments: list[str]
    deployment: str


@dataclass(frozen=True)
class ImageRequest:
    fields: dict[str, Any]
    images: list[tuple[str, bytes, str]]
    mask: Optional[tuple[str, bytes, str]]
    partial_images: int


# ── Endpoint, key and deployments ────────────────────────────────────────────────────────────────


def _normalize_endpoint(raw: str) -> str:
    """The ``/openai/v1`` base for any Azure address the portal shows (resource, project or full request
    URL); another host keeps its own path."""
    url = urlsplit(raw if "://" in raw else f"https://{raw}")
    if not url.hostname or url.username or url.password:
        raise ValueError("Enter the endpoint address, for example https://my-resource.openai.azure.com.")
    if url.scheme != "https" and not (url.scheme == "http" and url.hostname in ("127.0.0.1", "localhost", "::1")):
        raise ValueError("The endpoint must start with https:// so the API key is never sent unencrypted.")
    path = "/openai/v1" if url.hostname.endswith(_AZURE_HOSTS) else url.path.rstrip("/")
    return f"{url.scheme}://{url.netloc}{path}"


def _chat_endpoint() -> str:
    from hermes_cli.config import load_config

    model = load_config().get("model")
    if isinstance(model, dict) and str(model.get("provider") or "").strip().lower() == PROVIDER and model.get("base_url"):
        return str(model["base_url"]).strip()
    return get_secret_str("AZURE_FOUNDRY_BASE_URL").strip()


def _first(**candidates: str) -> tuple[str, Optional[str]]:
    return next(((value, source) for source, value in candidates.items() if value), ("", None))


def _connection() -> Connection:
    cfg = load_image_gen_config(PROVIDER)
    endpoint, endpoint_source = _first(image=str(cfg.get("base_url") or "").strip(), chat=_chat_endpoint())
    try:
        endpoint = _normalize_endpoint(endpoint)
    except ValueError:
        pass  # shown as typed in the settings form; _connection_problem refuses to use it
    api_key, api_key_source = _first(
        image=get_secret_str(IMAGE_KEY_ENV).strip(), chat=get_secret_str(CHAT_KEY_ENV).strip())
    configured = cfg.get("deployments")
    deployments = [str(name).strip() for name in configured if str(name).strip()] if isinstance(configured, list) else []
    default = str(cfg.get("model") or "").strip() or (deployments or [DEFAULT_DEPLOYMENT])[0]
    if default not in deployments:
        deployments.insert(0, default)
    return Connection(endpoint, endpoint_source, api_key, api_key_source, deployments, default)


def _connection_problem(connection: Connection) -> Optional[tuple[str, str]]:
    """``(message, error_type)`` when the stored settings cannot serve a request."""
    if not connection.endpoint:
        return ("No Azure endpoint is set for image generation. Set image_gen.azure-foundry.base_url to your "
                "resource's address, for example https://my-resource.openai.azure.com.", "auth_required")
    try:
        _normalize_endpoint(connection.endpoint)
    except ValueError as exc:
        return str(exc), "invalid_settings"
    if not connection.api_key:
        return (f"No Azure API key is set for image generation. Set {IMAGE_KEY_ENV}, or {CHAT_KEY_ENV} to share "
                "the chat provider's key.", "auth_required")
    return None


# ── Request validation ───────────────────────────────────────────────────────────────────────────


def _spoken(values: list[str]) -> str:
    return " or ".join(filter(None, (", ".join(values[:-1]), values[-1])))


def _whole(param: str, value: Any, low: int, high: int) -> int:
    if isinstance(value, bool) or not isinstance(value, int):
        raise InvalidOption(param, f"{param} must be a whole number.")
    if not low <= value <= high:
        raise InvalidOption(param, f"{param} must be between {low} and {high}.")
    return value


def _checked_size(value: Any) -> str:
    if value in OPTIONS["sizes"]:
        return value
    match = re.fullmatch(r"(\d{1,5})x(\d{1,5})", str(value))
    if not match:
        raise InvalidOption("size", "size must be auto or WIDTHxHEIGHT, for example 1536x1024.")
    rules = OPTIONS["size_rules"]
    width, height = int(match[1]), int(match[2])
    if not width or not height or width % rules["multiple_of"] or height % rules["multiple_of"]:
        raise InvalidOption("size", f"Width and height must both be multiples of {rules['multiple_of']}.")
    if max(width, height) > rules["max_edge"]:
        raise InvalidOption("size", f"Width and height can be at most {rules['max_edge']} pixels.")
    if max(width, height) > rules["max_ratio"] * min(width, height):
        raise InvalidOption("size", f"The image can be at most {rules['max_ratio']}:1 wide or tall.")
    if not rules["min_pixels"] <= width * height <= rules["max_pixels"]:
        raise InvalidOption("size", f"{width}x{height} is {width * height:,} pixels. The total must be between "
                                    f"{rules['min_pixels']:,} and {rules['max_pixels']:,}.")
    return f"{width}x{height}"


def _load_upload(param: str, label: str, ref: str) -> tuple[Any, tuple[str, bytes, str]]:
    """``(PIL header, multipart file)`` for one source image; Pillow reads only the header."""
    from PIL import Image

    try:
        data, _ = load_image_bytes(ref)
        header = Image.open(io.BytesIO(data))
    except Exception as exc:
        raise InvalidOption(param, f"{label} could not be read as an image: {str(exc)[:200]}") from exc
    kind = {"MPO": "jpeg"}.get(header.format or "", (header.format or "").lower())  # MPO: a phone's multi-picture JPEG
    if kind not in OPTIONS["input_formats"]:
        raise InvalidOption(param, f"{label} must be a PNG, JPEG or WebP file.")
    if len(data) > OPTIONS["max_input_bytes"]:
        raise InvalidOption(param, f"{label} is larger than {OPTIONS['max_input_bytes'] // 1024 ** 2} MB.")
    return header, (f"{param}.{kind}", data, f"image/{kind}")


def _load_mask(ref: str, first_image: Any) -> tuple[str, bytes, str]:
    header, upload = _load_upload("mask", "The mask", ref)
    if header.format != "PNG" or not (header.mode in ("RGBA", "LA", "PA") or "transparency" in header.info):
        raise InvalidOption("mask", "The mask must be a PNG with transparent areas where the image should change.")
    if header.size != first_image.size:
        raise InvalidOption("mask", "The mask must be the same size as the first image: "
                                    f"{first_image.width}x{first_image.height}, not {header.width}x{header.height}.")
    return upload


# The model is shown the masked area as a hole. Asked for something about the whole picture ("make the floor
# red") it repaints the rest and leaves the hole black, unless told that the hole is what to paint.
_MASK_PROMPT = (
    "The masked area of this image is missing and must be painted in completely, continuing the scene around it "
    "with matching light, texture and perspective. Leave everything outside the masked area exactly as it is. "
    "What the masked area should show: ")


def _build_request(deployment: str, prompt: str, aspect: str, sources: list[str], options: dict[str, Any]) -> ImageRequest:
    given = {name: value for name, value in options.items() if value is not None}
    if not prompt:
        raise InvalidOption("prompt", "Describe the image you want.")
    room = OPTIONS["max_prompt_chars"] - (len(_MASK_PROMPT) if given.get("mask") else 0)
    if len(prompt) > room:
        raise InvalidOption("prompt", f"The prompt can be at most {room:,} characters, but this one has {len(prompt):,}.")
    fields: dict[str, Any] = {
        "model": deployment, "prompt": prompt, "n": _whole("n", given.get("n", 1), 1, OPTIONS["max_images"]),
        "size": _checked_size(given.get("size", size_for(aspect)))}
    for name, choices in _CHOICES.items():
        if name in given:
            if given[name] not in OPTIONS[choices]:
                raise InvalidOption(name, f"{name} must be {_spoken(OPTIONS[choices])}.")
            fields[name] = given[name]
    output_format = fields.get("output_format", "png")
    if fields.get("background") == "transparent" and output_format not in OPTIONS["transparent_formats"]:
        raise InvalidOption("background", f"{output_format} has no transparency. Use png for a transparent background.")
    if "output_compression" in given:
        if output_format not in OPTIONS["compression_formats"]:
            raise InvalidOption("output_compression", "output_compression only applies to jpeg output.")
        fields["output_compression"] = _whole("output_compression", given["output_compression"], 0, 100)
    partial_images = _whole("partial_images", given.get("partial_images", 0), 0, OPTIONS["max_partial_images"])
    if partial_images and fields["n"] > OPTIONS["max_streamed_images"]:
        raise InvalidOption("partial_images", "Partial previews only work when generating one image. Set n to 1.")
    if len(sources) > OPTIONS["max_input_images"]:
        raise InvalidOption("images", f"At most {OPTIONS['max_input_images']} images can be edited at once.")
    if given.get("mask") and not sources:
        raise InvalidOption("mask", "A mask needs an image to edit.")
    loaded = [_load_upload("images", f"Image {index}", ref) for index, ref in enumerate(sources, 1)]
    mask = _load_mask(given["mask"], loaded[0][0]) if given.get("mask") else None
    if mask:
        fields["prompt"] = _MASK_PROMPT + prompt
    return ImageRequest(fields, [upload for _, upload in loaded], mask, partial_images)


# ── HTTP exchange ────────────────────────────────────────────────────────────────────────────────


def _build_client(openai: Any, connection: Connection) -> Any:
    """No SDK retries: a request that timed out or dropped may already have been billed."""
    from agent.process_bootstrap import build_keepalive_http_client

    return openai.OpenAI(
        api_key=connection.api_key, base_url=connection.endpoint, max_retries=0, timeout=_TIMEOUT_S,
        default_headers={"api-key": connection.api_key}, http_client=build_keepalive_http_client(connection.endpoint))


def _exchange(openai: Any, connection: Connection, request: ImageRequest) -> Iterator[Any]:
    """The SDK's stream events, or its one response when no partial images were asked for."""
    kwargs = dict(request.fields)
    if "complexity" in kwargs:  # not in the SDK's signature
        kwargs["extra_body"] = {"complexity": kwargs.pop("complexity")}
    if request.partial_images:
        kwargs.update(stream=True, partial_images=request.partial_images)
    client = _build_client(openai, connection)
    call = client.images.generate
    if request.images:
        call = client.images.edit
        kwargs["image"] = request.images
        if request.mask:
            kwargs["mask"] = request.mask
    # The key travels in Azure's own header only; the bearer header is for Entra ID tokens.
    response = call(**kwargs, extra_headers={"Authorization": openai.Omit()})
    if not request.partial_images:
        yield response
        return
    with response:
        yield from response


def _cancellable(exchange: Iterator[Any], is_cancelled: Callable[[], bool]) -> Iterator[Any]:
    """Drive the blocking *exchange* on a daemon thread so a cancel is noticed while it waits. The request is
    abandoned, not undone: its connection closes at the next event, and Azure may still bill it."""
    box: queue.Queue = queue.Queue()
    stop = threading.Event()

    def pump() -> None:
        try:
            for item in exchange:
                if stop.is_set():
                    return
                box.put((item, None))
            box.put((None, None))
        except Exception as exc:  # health: allow BLE001 -- raised again on the caller's thread
            box.put((None, exc))

    spawn_context_thread(pump, name="azure-foundry-image").start()
    while True:
        try:
            item, error = box.get(timeout=_CANCEL_POLL_S)
        except queue.Empty:
            if is_cancelled():
                stop.set()
                raise Cancelled from None
            continue
        if error is not None:
            raise error
        if item is None:
            return
        yield item


def _exchange_errors(openai: Any) -> tuple[type[Exception], ...]:
    import httpx

    # A drop or bad JSON in the middle of a stream reaches us as httpx's or json's own error.
    return openai.APIError, httpx.HTTPError, ValueError, Cancelled


def _describe_failure(exc: Exception, openai: Any, connection: Connection, deployment: str) -> dict[str, Any]:
    """``{error, error_type, param?, retry_after?}`` in words a user can act on, with the key scrubbed."""
    if isinstance(exc, Cancelled):
        return {"error": "Image generation was cancelled.", "error_type": "cancelled"}
    if isinstance(exc, openai.APITimeoutError):
        return {"error": f"Azure did not finish within {_TIMEOUT_S // 60} minutes.", "error_type": "timeout"}
    if isinstance(exc, openai.APIConnectionError):
        return {"error": f"Could not reach {connection.endpoint}. Check the endpoint address and your network.",
                "error_type": "connection_error"}
    if isinstance(exc, ValueError):
        return {"error": "Azure sent an answer that could not be read.", "error_type": "invalid_response"}
    if not isinstance(exc, openai.APIError):
        return {"error": "The connection to Azure dropped before the image was finished.", "error_type": "connection_error"}
    body = exc.body if isinstance(exc.body, dict) else {}
    status, code = getattr(exc, "status_code", 0), str(body.get("code") or "")
    message = str(body.get("message") or exc.message).replace(connection.api_key, "***")
    if status in (401, 403):
        return {"error": f"Azure refused the API key for {connection.endpoint}. Check that both belong to the same "
                         f"resource. ({message})", "error_type": "auth_failed"}
    if status == 404:
        return {"error": f"There is no deployment named {deployment} at {connection.endpoint}. ({message})",
                "error_type": "deployment_not_found"}
    if status == 429:
        wait = str(exc.response.headers.get("retry-after") or "")
        retry_after = int(wait) if wait.isdigit() else None
        when = f"in {retry_after} seconds" if retry_after else "in a minute"
        return {"error": f"The rate limit of {deployment} is used up. Try again {when}.", "error_type": "rate_limited",
                "retry_after": retry_after}
    if code in ("moderation_blocked", "content_policy_violation", "content_filter"):
        return {"error": message, "error_type": "content_blocked"}
    return {"error": message, "error_type": "api_error", "param": body.get("param")}


class AzureFoundryImageGenProvider(StaticImageGenProvider):
    """gpt-image deployments of an Azure AI Foundry resource."""

    provider_id = PROVIDER
    label = "Azure AI Foundry"
    setup = dict(
        name="Azure AI Foundry", badge="paid",
        tag="gpt-image deployments in your own Azure resource — text-to-image & image editing",
        key=IMAGE_KEY_ENV, prompt="Azure API key for image generation", url="https://ai.azure.com/",
        aliases=(CHAT_KEY_ENV,))

    def is_available(self) -> bool:
        return _connection_problem(_connection()) is None and openai_importable()

    def list_models(self) -> list[dict[str, Any]]:
        return [{"id": name, "display": name, "speed": "", "strengths": "Your Azure deployment", "price": "varies"}
                for name in _connection().deployments]

    def default_model(self) -> Optional[str]:
        return _connection().deployment

    def capabilities(self) -> dict[str, Any]:
        return {
            "modalities": ["text", "image"],
            # image_url counts against the same limit; the combined total is enforced per request.
            "max_reference_images": OPTIONS["max_input_images"], "max_source_images": OPTIONS["max_input_images"],
            "creative_controls": ["size", "quality", "background", "output_format"],
            "options": OPTIONS}

    def get_settings(self) -> dict[str, Any]:
        connection = _connection()
        return {
            "endpoint": connection.endpoint, "endpoint_source": connection.endpoint_source,
            "deployments": connection.deployments, "deployment": connection.deployment,
            "api_key_set": bool(connection.api_key), "api_key_source": connection.api_key_source}

    def plan_settings(self, changes: dict[str, Any]) -> ImageSettingsPlan:
        section, config, secrets = f"image_gen.{PROVIDER}", {}, {}
        if (endpoint := changes.get("endpoint")) is not None:
            config[f"{section}.base_url"] = _normalize_endpoint(endpoint.strip()) if endpoint.strip() else ""
        deployments, default = changes.get("deployments"), changes.get("deployment")
        if deployments is not None:
            deployments = list(dict.fromkeys(name.strip() for name in deployments))
            if not deployments:
                raise ValueError("Add at least one deployment.")
            if bad := next((name for name in deployments if not re.fullmatch(r"[A-Za-z0-9._-]{1,64}", name)), None):
                raise ValueError(f"'{bad}' is not a deployment name. Use letters, numbers, dots, dashes and underscores.")
            config[f"{section}.deployments"] = deployments
            default = default or deployments[0]
        if default is not None:
            if default not in (deployments or _connection().deployments):
                raise ValueError(f"'{default}' is not one of your deployments.")
            config[f"{section}.model"] = default
        if (api_key := changes.get("api_key")) is not None:
            api_key = api_key.strip()
            if any(char.isspace() or not char.isascii() or not char.isprintable() for char in api_key):
                raise ValueError("The API key contains spaces or characters a key cannot have. Paste it again.")
            secrets[IMAGE_KEY_ENV] = api_key or None
        return ImageSettingsPlan(config, secrets)

    def connection_to_share(self) -> dict[str, Any]:
        connection = _connection()
        if problem := _connection_problem(connection):
            raise ValueError(problem[0])
        return {"endpoint": connection.endpoint, "deployments": connection.deployments,
                "deployment": connection.deployment, "api_key": connection.api_key}

    def test_connection(self) -> dict[str, Any]:
        connection = _connection()
        if problem := _connection_problem(connection):
            return {"ok": False, "message": problem[0], "error_type": problem[1]}
        openai, missing = import_openai(PROVIDER, DEFAULT_ASPECT_RATIO)
        if missing:
            return {"ok": False, "message": missing["error"], "error_type": missing["error_type"]}
        connected = f"Connected to {connection.deployment}."
        # Azure checks the key, then the deployment, then the parameters: a quality that does not exist is
        # refused only once the first two passed, and nothing is generated.
        probe = {"model": connection.deployment, "prompt": "connection test", "quality": "connection-test"}
        try:
            next(_exchange(openai, connection, ImageRequest(probe, [], None, 0)))
        except _exchange_errors(openai) as exc:
            failure = _describe_failure(exc, openai, connection, connection.deployment)
            if failure.get("param") == "quality":
                return {"ok": True, "message": connected}
            if failure["error_type"] == "rate_limited":
                return {"ok": True, "message": f"{connected} {failure['error']}"}
            return {"ok": False, "message": failure["error"], "error_type": failure["error_type"]}
        return {"ok": True, "message": connected}

    def generate(
        self, prompt: str, aspect_ratio: str = DEFAULT_ASPECT_RATIO, *,
        image_url: Optional[str] = None, reference_image_urls: Optional[list[str]] = None,
        model: Optional[str] = None, on_partial: Optional[Callable[[int, str], None]] = None,
        is_cancelled: Callable[[], bool] = lambda: False, **kwargs: Any,
    ) -> dict[str, Any]:
        prompt, aspect = (prompt or "").strip(), resolve_aspect_ratio(aspect_ratio)
        connection = _connection()
        # ``model`` can be the shared image_gen.model, left over from another provider.
        deployment = model if model in connection.deployments else connection.deployment
        fail = error_factory(PROVIDER, aspect, model=deployment, prompt=prompt)
        if problem := _connection_problem(connection):
            return fail(*problem)
        openai, missing = import_openai(PROVIDER, aspect)
        if missing:
            return missing
        try:
            request = _build_request(
                deployment, prompt, aspect, collect_source_images(image_url, reference_image_urls), kwargs)
        except InvalidOption as exc:
            return {**fail(str(exc), "invalid_argument"), "param": exc.param}

        finals: list[Any] = []
        usage = None
        try:
            for item in _cancellable(_exchange(openai, connection, request), is_cancelled):
                kind = str(getattr(item, "type", ""))
                if kind.endswith(".partial_image"):
                    if on_partial is not None:
                        on_partial(item.partial_image_index, item.b64_json)
                    continue
                finals.extend([item] if kind.endswith(".completed") else getattr(item, "data", None) or [])
                usage = getattr(item, "usage", None) or usage
        except _exchange_errors(openai) as exc:
            failure = _describe_failure(exc, openai, connection, deployment)
            return {**fail(failure.pop("error"), failure.pop("error_type")), **failure}
        # Recorded before the images are saved: the tokens are billed either way.
        record_token_usage(usage, model=deployment, provider=PROVIDER, base_url=connection.endpoint)
        encoded = [image.b64_json for image in finals if getattr(image, "b64_json", None)]
        if not encoded:
            return fail("Azure returned no image.", "empty_response")
        output_format = request.fields.get("output_format", "png")
        try:
            paths = [str(save_b64_image(b64, prefix="azure_foundry", extension=_EXTENSIONS.get(output_format, output_format)))
                     for b64 in encoded]
        except (OSError, ValueError) as exc:
            return fail(f"The image was generated but could not be saved: {exc}", "io_error")
        extra = {
            "images": paths, "settings": {k: v for k, v in request.fields.items() if k not in ("model", "prompt")},
            "input_images": len(request.images), "masked": request.mask is not None,
            "usage": usage.to_dict(mode="json") if usage else None}
        return success_response(
            image=paths[0], model=deployment, prompt=prompt, aspect_ratio=aspect, provider=PROVIDER,
            modality="image" if request.images else "text", extra=extra)


def register(ctx) -> None:
    ctx.register_image_gen_provider(AzureFoundryImageGenProvider())
