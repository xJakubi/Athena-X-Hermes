"""Image-generation JSON-RPC handlers. ``image.generate`` is the ws twin of the image_generate tool
for UI surfaces (avatar pickers, artifact panes); its result is a data URL: a remote desktop can't read a
gateway file path and hosted URLs are often CORS-opaque to a renderer canvas. ``images.*`` is the Images
page: every option of a provider that declares them, reached through the provider ABC only. Bodies are
rebound onto server.py's globals (method_ctx.bind_module) and reference them bare.
"""

import threading

from .method_ctx import HandlerRegistry, bind_module

_registry = HandlerRegistry()
# Mirrors ui-tui/src/config/limits.ts INLINE_IMAGE_MAX_COLS/ROWS: no client gets a bigger preview.
_MAX_PREVIEW_COLS = 64
_MAX_PREVIEW_ROWS = 16
method = _registry.method
_profile_scoped = _registry.profile_scoped
# request_id → cancel flag of each running images.create. A request holds one of the RPC pool's few
# workers until the provider answers, so only some of the pool may be spent on them.
_MAX_RUNNING_IMAGES = 3
_running_images: dict[str, threading.Event] = {}
_running_images_lock = threading.Lock()


def _image_to_data_url(ref: str, cap: int):
    """Fetch a URL or read a local path into a data URL; None when missing, over *cap*, or failing."""
    import base64
    import mimetypes
    import os
    try:
        if ref.startswith(("http://", "https://")):
            # Provider-result URLs are remote-party-controlled — same SSRF guard as
            # agent/provider_media.save_url (which may have fallen back to the bare URL).
            from utils.url_safety import create_ssrf_safe_client, is_safe_url
            if not is_safe_url(ref):
                return None
            with create_ssrf_safe_client(timeout=60, follow_redirects=True) as client, \
                    client.stream("GET", ref, headers={"User-Agent": "hermes-agent"}) as resp:
                resp.raise_for_status()
                if resp.headers.get("content-length") and int(resp.headers["content-length"]) > cap:
                    return None
                chunks, total = [], 0
                for chunk in resp.iter_bytes():
                    total += len(chunk)
                    if total > cap:
                        return None
                    chunks.append(chunk)
                data = b"".join(chunks)
                mime = (resp.headers.get("content-type") or "image/png").split(";", 1)[0].strip()
        elif os.path.isfile(ref):
            if os.path.getsize(ref) > cap:
                return None
            with open(ref, "rb") as fh:
                data = fh.read(cap + 1)
            mime = mimetypes.guess_type(ref)[0] or "image/png"
        else:
            return None
        if len(data) > cap:
            return None
        mime = mime if mime.startswith("image/") else "image/png"
        return f"data:{mime};base64,{base64.b64encode(data).decode('ascii')}"
    except Exception:
        return None


@method("image.generate")
def _(rid, params: dict) -> dict:
    """Params: ``prompt`` (required unless ``probe``), ``aspect_ratio``
    (landscape|square|portrait), ``probe`` (availability only), ``max_bytes`` (cap
    on the data URL, default 8MB, max 16MB). Result: ``{available, success, image,
    image_data, error}`` — ``image_data`` is omitted when the download fails, so
    callers fall back to ``image`` (the backend's URL/path)."""
    try:
        from tools.image_generation_tool import check_image_generation_requirements
        available = bool(check_image_generation_requirements())
    except Exception:
        available = False
    if is_truthy_value(params.get("probe", False)):
        return _ok(rid, {"available": available})
    if not available:
        return _ok(rid, {
            "available": False, "success": False,
            "error": "No image generation backend configured (run `hermes tools` to enable one)."})
    prompt = str(params.get("prompt") or "").strip()
    if not prompt:
        return _err(rid, 4071, "prompt required")
    aspect = str(params.get("aspect_ratio") or "square").strip().lower()
    try:
        cap = min(int(params.get("max_bytes", 8_000_000) or 8_000_000), 16_000_000)
    except (TypeError, ValueError):
        cap = 8_000_000
    try:
        # Full provider dispatcher — same path as the model tool (source-image confinement,
        # plugin providers, managed routing, FAL fallback); the FAL leaf bypassed providers.
        from tools.image_generation_tool import _handle_image_generate
        result = json.loads(_handle_image_generate({"prompt": prompt, "aspect_ratio": aspect}))
    except Exception as e:
        return _err(rid, 5071, str(e))
    if not result.get("success"):
        return _ok(rid, {"available": True, "success": False,
                         "error": str(result.get("error") or "generation failed")})
    image_ref = str(result.get("image") or "")
    data_url = _image_to_data_url(image_ref, cap) if image_ref else None
    return _ok(rid, {"available": True, "success": True, "image": image_ref,
                     **({"image_data": data_url} if data_url else {})})


@method("image.render")
def _(rid, params: dict) -> dict:
    """Params: ``path``, ``cols``/``rows`` (cell budget), ``graphics`` (client owns a real
    terminal), ``terminal`` (the client's own protocol pick). Result: ``{mode, cols, rows, ...}``
    — see ``ImageRenderResult``."""
    from agent.terminal_image import local_image_path, render_inline_image, resolve_inline_mode
    # The client's terminal, never this process's env: one gateway serves many clients.
    mode = resolve_inline_mode(_display_cfg().get("inline_images", "auto"), graphics=params.get("graphics") is True,
                               detected="kitty" if params.get("terminal") == "kitty" else "unicode")
    path = local_image_path(params.get("path"))
    try:
        cols, rows = int(params.get("cols") or 0), int(params.get("rows") or 0)
    except (TypeError, ValueError):
        return _err(rid, 4072, "cols and rows must be integers")
    # A preview, whoever asks: past the TUI's own budget the reply grows by the cell (8 ints each).
    cols, rows = min(cols, _MAX_PREVIEW_COLS), min(rows, _MAX_PREVIEW_ROWS)
    image = render_inline_image(path, mode=mode, max_cols=cols, max_rows=rows) if path else None
    if image is None:
        return _ok(rid, {"mode": "off"})
    if image.mode == "kitty":
        return _ok(rid, {"mode": "kitty", "cols": image.cols, "rows": image.rows, "color": image.color,
                         "transmit": image.transmit, "placeholder": image.placeholder})
    return _ok(rid, {"mode": "unicode", "cols": image.cols, "rows": image.rows,
                     "cells": [[[*top, *bottom] for top, bottom in row] for row in image.cells]})


# ── The Images page ──────────────────────────────────────────────────────────────────────────


def _images_error(rid, message: str, error_type: str, **data):
    code = 4073 if error_type in ("invalid_argument", "busy") else 5073
    return _err(rid, code, message, {"error_type": error_type, **{k: v for k, v in data.items() if v is not None}})  # ty: ignore[unresolved-reference]  # server binding


def _images_params(rid, params: dict, model):
    from pydantic import ValidationError
    try:
        return model.model_validate(params), None
    except ValidationError as exc:
        problem = exc.errors(include_input=False)[0]
        field = str(problem["loc"][0]) if problem["loc"] else "params"
        return None, _images_error(rid, f"{field}: {problem['msg']}", "invalid_argument", param=field)


def _images_request(rid, params: dict, model):
    """``(request, provider, error)``: typed params and the image provider they name. Only a provider that
    declares ``options`` qualifies."""
    from tools.image_generation_tool import _get_plugin_provider
    request, err = _images_params(rid, params, model)
    if err:
        return None, None, err
    provider = _get_plugin_provider(request.provider)
    if provider is None or not provider.capabilities().get("options"):
        return None, None, _images_error(
            rid, f"'{request.provider}' is not an image provider with settings.", "invalid_argument", param="provider")
    return request, provider, None


def _active_image_provider():
    from agent.provider_registry import configured_provider_name
    return configured_provider_name("image_gen", logger)  # ty: ignore[unresolved-reference]  # server binding


def _images_everywhere() -> bool | None:
    from hermes_cli.config import load_config
    section = load_config().get("image_gen")
    chosen = section.get("everywhere") if isinstance(section, dict) else None
    return chosen if isinstance(chosen, bool) else None


def _images_settings(provider) -> dict:
    return {"provider": provider.name, "active": provider.name == _active_image_provider(),
            "everywhere": _images_everywhere(), **provider.get_settings()}


def _save_image_settings(provider, changes: dict, *, activate: bool, everywhere: bool | None) -> None:
    """Write one profile's settings, the bound one's. Everything is checked before the first write."""
    from hermes_cli.config import remove_env_value, require_env_writable, save_env_value
    plan = provider.plan_settings(changes)
    for name in plan.secrets:
        require_env_writable(name, "set")
    sets = {**plan.config, **({"image_gen.provider": provider.name} if activate else {}),
            **({} if everywhere is None else {"image_gen.everywhere": everywhere})}
    _refuse_managed_keys(*sets)  # ty: ignore[unresolved-reference]  # server binding
    if sets:
        # The legacy flag would keep routing the agent's image tool to the managed gateway.
        _write_config_changes(sets, ("image_gen.use_gateway",) if activate else ())  # ty: ignore[unresolved-reference]  # server binding
    for name, value in plan.secrets.items():
        save_env_value(name, value) if value else remove_env_value(name)


def _share_image_settings(provider) -> list[str]:
    """Give every profile the bound one's connection; the names of those that could not take it."""
    from hermes_cli.profiles import list_profiles
    connection, missed = provider.connection_to_share(), []
    for name in [info.name for info in list_profiles(lazy_skill_count=True)]:
        try:
            home = _profile_home(name)  # ty: ignore[unresolved-reference]  # server binding
            with _session_profile_runtime_scope({"profile_home": str(home) if home else None}):  # ty: ignore[unresolved-reference]  # server binding
                _save_image_settings(provider, connection, activate=True, everywhere=True)
        except Exception:
            # One locked or broken agent must not keep the others from getting it. Never log the connection.
            logger.warning("image settings could not be saved for profile %s", name)  # ty: ignore[unresolved-reference]  # server binding
            missed.append(name)
    return missed


@method("images.capabilities")
@_profile_scoped
def _(rid, params: dict) -> dict:
    from agent.image_gen_registry import list_providers  # ty: ignore[missing-module-member]
    from hermes_cli.plugins import _ensure_plugins_discovered
    _ensure_plugins_discovered()
    active = _active_image_provider()
    return _ok(rid, {"providers": [  # ty: ignore[unresolved-reference]  # server binding
        {"provider": provider.name, "label": provider.display_name, "configured": provider.is_available(),
         "active": provider.name == active, "models": [row["id"] for row in provider.list_models()],
         "default_model": provider.default_model(), "options": options}
        for provider in list_providers() if (options := provider.capabilities().get("options"))]})


@method("images.settings.get")
@_profile_scoped
def _(rid, params: dict) -> dict:
    from tui_gateway.contracts.images import ImagesProviderParams
    _request, provider, err = _images_request(rid, params, ImagesProviderParams)
    return err or _ok(rid, _images_settings(provider))  # ty: ignore[unresolved-reference]  # server binding


@method("images.settings.set")
@_profile_scoped
def _(rid, params: dict) -> dict:
    """The provider validates and names the keys to write; everything is checked before the first write."""
    from hermes_cli.config_backend import ConfigWriteError
    from tui_gateway.contracts.images import ImagesSettingsSetParams
    request, provider, err = _images_request(rid, params, ImagesSettingsSetParams)
    if err:
        return err
    try:
        _save_image_settings(
            provider, request.model_dump(exclude_none=True, include={"endpoint", "deployments", "deployment", "api_key"}),
            activate=request.activate or request.everywhere is True, everywhere=request.everywhere)
        missed = _share_image_settings(provider) if request.everywhere else []
    except (ValueError, ConfigWriteError) as exc:
        return _images_error(rid, str(exc), "invalid_argument")
    return _ok(rid, {**_images_settings(provider), "not_shared": missed})  # ty: ignore[unresolved-reference]  # server binding


@method("images.test")
@_profile_scoped
def _(rid, params: dict) -> dict:
    from tui_gateway.contracts.images import ImagesProviderParams
    _request, provider, err = _images_request(rid, params, ImagesProviderParams)
    return err or _ok(rid, provider.test_connection())  # ty: ignore[unresolved-reference]  # server binding


@method("images.create")
@_profile_scoped
def _(rid, params: dict) -> dict:
    from agent.image_gen_history import record_generation
    from tui_gateway.contracts.images import ImagesCreateParams
    request, provider, err = _images_request(rid, params, ImagesCreateParams)
    if err:
        return err
    if request.model and request.model not in [row["id"] for row in provider.list_models()]:
        return _images_error(rid, f"'{request.model}' is not one of your deployments.", "invalid_argument", param="model")
    request_id, cancel = request.request_id, threading.Event()
    with _running_images_lock:
        if request_id in _running_images:
            return _images_error(rid, "This request is already running.", "invalid_argument", param="request_id")
        if len(_running_images) >= _MAX_RUNNING_IMAGES:
            return _images_error(rid, f"{_MAX_RUNNING_IMAGES} image requests are already running. "
                                      "Wait for one to finish or cancel it.", "busy")
        _running_images[request_id] = cancel
    mime = f"image/{request.output_format or 'png'}"
    options = request.model_dump(
        exclude_none=True, exclude={"profile", "provider", "request_id", "prompt", "images"})
    try:
        result = provider.generate(
            request.prompt, **{"size": "auto", **options}, reference_image_urls=request.images,
            is_cancelled=cancel.is_set, on_partial=lambda index, b64: _emit("images.partial", "", {  # ty: ignore[unresolved-reference]  # server binding
                "request_id": request_id, "index": index, "image_data": f"data:{mime};base64,{b64}"}))
    finally:
        with _running_images_lock:
            del _running_images[request_id]
    if not result["success"]:
        return _images_error(rid, result["error"], result["error_type"],
                             param=result.get("param"), retry_after=result.get("retry_after"))
    if (record := record_generation(result)) is None:
        return _images_error(rid, "The provider finished without saving an image.", "empty_response")
    return _ok(rid, record)  # ty: ignore[unresolved-reference]  # server binding


@method("images.cancel")
def _(rid, params: dict) -> dict:
    """Runs inline, off the pool, so it lands while every worker is busy."""
    with _running_images_lock:
        cancel = _running_images.get(str(params.get("request_id") or ""))
    if cancel is not None:
        cancel.set()
    return _ok(rid, {"cancelled": cancel is not None})  # ty: ignore[unresolved-reference]  # server binding


@method("images.list")
@_profile_scoped
def _(rid, params: dict) -> dict:
    from agent.image_gen_history import list_generations
    from tui_gateway.contracts.images import ImagesListParams
    request, err = _images_params(rid, params, ImagesListParams)
    if err:
        return err
    records, following = list_generations(limit=request.limit, before=request.before)
    return _ok(rid, {"records": records, "next": following})  # ty: ignore[unresolved-reference]  # server binding


def register(server) -> None:
    bind_module(globals(), server, skip=("_",))
    # Plugin discovery, disk and network: never on the socket's read loop. Cancel must stay inline.
    server._LONG_HANDLERS = server._LONG_HANDLERS | {
        name for name in _registry.names() if name.startswith("images.") and name != "images.cancel"}
