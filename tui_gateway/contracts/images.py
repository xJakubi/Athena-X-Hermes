"""Contracts for the Images page: ``images.*`` (``tui_gateway/methods_images.py``).

``image.generate`` (singular) stays the one-shot helper for avatars; these methods expose everything an
image provider declares in ``capabilities()["options"]`` and are the same for every such provider.

A refused call is a JSON-RPC error whose message can be shown as is. ``4073``: the request is wrong
(``data.error_type`` ``invalid_argument`` + ``data.param``, or ``busy``). ``5073``: the provider failed
(``data.error_type`` one of ``auth_required``, ``auth_failed``, ``deployment_not_found``, ``rate_limited``
with ``data.retry_after`` seconds, ``content_blocked``, ``timeout``, ``connection_error``, ``cancelled``,
``empty_response``, ``io_error``, ``api_error``, ...).
"""

from __future__ import annotations

from typing import Literal

from pydantic import Field

from .base import Params, Payload, Result
from .common import OpenModel, ProfileParams
from .registry import event, method


class ImagesProviderParams(ProfileParams):
    provider: str  # a ``provider`` from images.capabilities


# ── images.capabilities ───────────────────────────────────────────────────────────────────────


class ImageSizeRules(Result):
    """What a custom ``WIDTHxHEIGHT`` must satisfy."""

    multiple_of: int
    max_edge: int
    max_ratio: float
    min_pixels: int
    max_pixels: int


class ImageOptions(Result):
    """The values and limits one provider accepts for ``images.create``."""

    max_prompt_chars: int
    max_images: int
    max_input_images: int
    max_input_bytes: int  # per image
    input_formats: list[str]
    mask: bool
    sizes: list[str]
    size_rules: ImageSizeRules
    qualities: list[str]
    backgrounds: list[str]
    transparent_formats: list[str]  # output formats a transparent background works with
    output_formats: list[str]
    compression_formats: list[str]  # output formats output_compression applies to
    moderations: list[str]
    complexities: list[str]
    max_partial_images: int
    max_streamed_images: int  # highest ``n`` that partial_images works with


class ImageProviderCapabilities(Result):
    provider: str
    label: str
    configured: bool  # has an endpoint and a key
    active: bool  # the agent's image tool uses it
    models: list[str]
    default_model: str | None = None
    options: ImageOptions


class ImagesCapabilitiesResult(Result):
    providers: list[ImageProviderCapabilities]


method("images.capabilities", params=ProfileParams, result=ImagesCapabilitiesResult,
       doc="Image providers the Images page can use, with every option and limit each one accepts.")


# ── images.settings.get / images.settings.set / images.test ───────────────────────────────────


class ImageSettings(Result):
    """``*_source``: ``image`` is the provider's own setting, ``chat`` the chat provider's it falls back to."""

    provider: str
    active: bool
    endpoint: str
    endpoint_source: Literal["image", "chat"] | None = None
    deployments: list[str]
    deployment: str
    api_key_set: bool
    api_key_source: Literal["image", "chat"] | None = None
    everywhere: bool | None = None  # every agent on this machine was given it, and new ones are too; None: never chosen
    not_shared: list[str] = Field(default_factory=list)  # agents that could not be given it just now


method("images.settings.get", params=ImagesProviderParams, result=ImageSettings,
       doc="An image provider's endpoint and deployments, and whether a key is set (never the key).")


class ImagesSettingsSetParams(ImagesProviderParams):
    """Absent fields stay as they are. An empty ``endpoint`` or ``api_key`` clears the provider's own value,
    which brings the chat provider's back. ``activate`` makes it the agent's image provider. ``everywhere``
    does both for every agent on this machine, and for each one created later; false ends that for new ones."""

    # A validation error must not quote the key back.
    model_config = Params.model_config | {"hide_input_in_errors": True}

    endpoint: str | None = None
    deployments: list[str] | None = None
    deployment: str | None = None
    api_key: str | None = None
    activate: bool = False
    everywhere: bool | None = None


method("images.settings.set", params=ImagesSettingsSetParams, result=ImageSettings,
       doc="Save an image provider's settings to config.yaml and its key to .env; answers like images.settings.get.")


class ImagesTestResult(Result):
    ok: bool
    message: str
    error_type: str | None = None


method("images.test", params=ImagesProviderParams, result=ImagesTestResult,
       doc="Check endpoint, key and default deployment without generating (or paying for) an image.")


# ── images.create / images.cancel ─────────────────────────────────────────────────────────────


class ImagesCreateParams(ImagesProviderParams):
    """Generate, or edit when ``images`` is not empty. Each image and the mask is a data URL, an http(s) URL
    or an absolute path on the gateway's machine. ``request_id`` is the client's own id: it tags
    ``images.partial`` events and is what ``images.cancel`` takes."""

    request_id: str = Field(min_length=1, max_length=128)
    prompt: str
    model: str | None = None  # one of the provider's ``models``
    images: list[str] = Field(default_factory=list)
    mask: str | None = None
    n: int | None = None
    size: str | None = None
    quality: str | None = None
    background: str | None = None
    output_format: str | None = None
    output_compression: int | None = None
    moderation: str | None = None
    complexity: str | None = None
    partial_images: int | None = None


class GeneratedImage(Result):
    path: str  # on the gateway's machine; ``GET /api/media?path=`` answers it as ``{data_url}``, up to 25 MiB
    mime: str
    width: int | None = None
    height: int | None = None


class ImageRequestSettings(Result):
    """The options as requested; an absent one was left to the model."""

    n: int | None = None
    size: str | None = None
    quality: str | None = None
    background: str | None = None
    output_format: str | None = None
    output_compression: int | None = None
    moderation: str | None = None
    complexity: str | None = None


class ImageUsage(OpenModel):
    input_tokens: int | None = None
    output_tokens: int | None = None
    total_tokens: int | None = None


class ImageRecord(Result):
    """``agent/image_gen_history.py``: one finished request."""

    id: str
    created_at: float  # epoch seconds
    provider: str
    model: str
    prompt: str
    modality: Literal["text", "image"]
    settings: ImageRequestSettings
    input_images: int
    masked: bool
    images: list[GeneratedImage]
    usage: ImageUsage | None = None


method("images.create", params=ImagesCreateParams, result=ImageRecord,
       doc="Generate or edit images; answers when they are saved, so give the call no short client deadline.")


class ImagesPartialPayload(Payload):
    """``partial_images`` is a maximum: a fast render sends fewer previews, or none."""

    request_id: str
    index: int
    image_data: str  # data URL


event("images.partial", ImagesPartialPayload,
      doc="A preview of a running images.create, sent only to the client that started it.")


class ImagesCancelParams(Params):
    request_id: str


class ImagesCancelResult(Result):
    cancelled: bool  # false: no such request is running


method("images.cancel", params=ImagesCancelParams, result=ImagesCancelResult,
       doc="Stop waiting for a running images.create, which then fails as cancelled. The provider may still bill it.")


# ── images.list ───────────────────────────────────────────────────────────────────────────────


class ImagesListParams(ProfileParams):
    limit: int = Field(default=50, ge=1, le=200)
    before: str | None = None  # ``next`` of the previous page


class ImagesListResult(Result):
    records: list[ImageRecord]
    next: str | None


method("images.list", params=ImagesListParams, result=ImagesListResult,
       doc="Generated images, newest first, with their prompt and settings; the agent's own included.")
