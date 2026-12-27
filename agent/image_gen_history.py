"""What was asked for each generated image: one JSON record per finished request in
``$HERMES_HOME/cache/generated/image_records/``. Names sort by time, so a page opens only its own records, and
images are stored by file name, so a record survives a profile rename."""

from __future__ import annotations

import logging
import mimetypes
import os
import time
import uuid
from pathlib import Path
from typing import Any, Optional

from agent.provider_media import GENERATED_SUBDIR, cache_dir
from utils import atomic_json_write, read_json_or_empty

logger = logging.getLogger(__name__)

_SETTINGS = ("n", "size", "quality", "background", "output_format", "output_compression", "moderation", "complexity")


def _images_dir() -> Path:
    return cache_dir(f"{GENERATED_SUBDIR}/images")


def _records_dir() -> Path:
    return cache_dir(f"{GENERATED_SUBDIR}/image_records")


def _image_entry(path: Path) -> dict[str, Any]:
    from PIL import Image

    try:
        with Image.open(path) as image:
            width, height = image.size
    except (OSError, Image.DecompressionBombError):  # an SVG, or beyond Pillow's limits: listed without dimensions
        width = height = None
    return {"file": path.name, "mime": mimetypes.guess_type(path.name)[0] or "image/png", "width": width, "height": height}


def _view(record: dict[str, Any]) -> Optional[dict[str, Any]]:
    """The record with absolute image paths; ``None`` once its images are gone."""
    folder = _images_dir()
    images = [{"path": str(folder / image["file"]), **{key: image[key] for key in ("mime", "width", "height")}}
              for image in record.get("images") or [] if (folder / image["file"]).is_file()]
    return {**record, "images": images} if images else None


def record_generation(result: dict[str, Any]) -> Optional[dict[str, Any]]:
    """Remember a successful :meth:`ImageGenProvider.generate` result and return its record; ``None`` when it
    left no file in the generated-image cache (a bare URL)."""
    local = [Path(ref) for ref in result.get("images") or [result.get("image")] if isinstance(ref, str) and os.path.isfile(ref)]
    files = [path for path in local if path.parent == _images_dir()]
    if not files:
        return None
    now = time.time()
    settings = result.get("settings") or result  # other providers report these beside the image
    record = {
        "id": f"{int(now * 1000):013d}-{uuid.uuid4().hex[:8]}", "created_at": now,
        "provider": str(result.get("provider") or ""), "model": str(result.get("model") or ""),
        "prompt": str(result.get("prompt") or ""), "modality": "image" if result.get("modality") == "image" else "text",
        "settings": {name: settings[name] for name in _SETTINGS if settings.get(name) is not None},
        "input_images": int(result.get("input_images") or 0), "masked": bool(result.get("masked")),
        "images": [_image_entry(path) for path in files], "usage": result.get("usage")}
    try:
        atomic_json_write(_records_dir() / f"{record['id']}.json", record)
    except OSError as exc:  # the images are already paid for and saved: hand them over anyway
        logger.warning("Could not record generated image %s: %s", files[0].name, exc)
    return _view(record)


def list_generations(*, limit: int, before: Optional[str] = None) -> tuple[list[dict[str, Any]], Optional[str]]:
    """``(records, next)``, newest first; pass ``next`` back as ``before`` for the following page."""
    folder = _records_dir()
    ids = sorted((path.stem for path in folder.glob("*.json") if before is None or path.stem < before), reverse=True)
    records: list[dict[str, Any]] = []
    for index, record_id in enumerate(ids):
        if len(records) == limit:
            return records, ids[index - 1]
        record = read_json_or_empty(folder / f"{record_id}.json")
        if record and (view := _view(record)):
            records.append(view)
    return records, None
