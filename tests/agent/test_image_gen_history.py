"""Image history never costs the caller an image that was already generated (and paid for)."""

from __future__ import annotations

import pytest

from agent import image_gen_history
from agent.image_gen_provider import save_b64_image
from tests._fixtures.azure_images import B64


@pytest.fixture(autouse=True)
def _home(tmp_path, monkeypatch):
    monkeypatch.setenv("HERMES_HOME", str(tmp_path))


def _disk_full(*args, **kwargs):
    raise OSError(28, "No space left on device")


def test_a_record_that_cannot_be_written_still_hands_over_the_image(monkeypatch):
    path = str(save_b64_image(B64))
    monkeypatch.setattr(image_gen_history, "atomic_json_write", _disk_full)
    record = image_gen_history.record_generation({"image": path, "prompt": "a fox", "provider": "x", "model": "m"})
    assert record["images"][0]["path"] == path
    assert image_gen_history.list_generations(limit=5) == ([], None)


@pytest.mark.parametrize("image", ["https://cdn.example.com/a.png", f"data:image/png;base64,{B64}"])
def test_a_result_without_a_local_file_is_skipped_without_touching_the_disk(monkeypatch, image):
    monkeypatch.setattr(image_gen_history, "cache_dir", _disk_full)
    assert image_gen_history.record_generation({"image": image, "prompt": "a fox"}) is None


def test_a_file_outside_the_generated_cache_is_never_listed(tmp_path):
    outside = tmp_path / "private.png"
    outside.write_bytes(b"x")
    assert image_gen_history.record_generation({"image": str(outside), "prompt": "a fox"}) is None


def test_only_known_settings_of_another_provider_are_kept():
    result = {"image": str(save_b64_image(B64)), "prompt": "p", "size": "1024x1024", "quality": None, "revised_prompt": "r"}
    assert image_gen_history.record_generation(result)["settings"] == {"size": "1024x1024"}
