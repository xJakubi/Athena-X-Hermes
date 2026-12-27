"""A fake Azure AI Foundry ``/openai/v1`` image server on 127.0.0.1, with request capture."""

from __future__ import annotations

import base64
import contextlib
import io
import json
import threading
from email.parser import BytesParser
from email.policy import HTTP
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

from PIL import Image

KEY = "azure-image-key-0123456789"


def png(size=(64, 64), mode="RGBA", color=(200, 30, 30, 0), fmt="PNG") -> bytes:
    buf = io.BytesIO()
    Image.new(mode, size, color[: len(mode)] if mode != "L" else 0).save(buf, format=fmt)
    return buf.getvalue()


def data_url(data: bytes, mime="image/png") -> str:
    return f"data:{mime};base64,{base64.b64encode(data).decode()}"


B64 = base64.b64encode(png()).decode()


class FakeAzure:
    """Answers with ``reply`` (status, headers, body bytes or an iterable of chunks); records requests."""

    def __init__(self):
        self.requests: list[dict] = []
        self.reply = lambda request: ok(1)
        fake = self

        class Handler(BaseHTTPRequestHandler):
            def do_POST(self):
                body = self.rfile.read(int(self.headers["Content-Length"]))
                request = {"path": self.path, "headers": dict(self.headers), **_parse_body(self.headers["Content-Type"], body)}
                fake.requests.append(request)
                status, headers, chunks = fake.reply(request)
                self.send_response(status)
                for name, value in headers.items():
                    self.send_header(name, value)
                self.end_headers()
                with contextlib.suppress(OSError):  # a cancelled client hangs up
                    for chunk in [chunks] if isinstance(chunks, bytes) else chunks:
                        self.wfile.write(chunk)
                        self.wfile.flush()

            def log_message(self, *args):
                pass

        self.httpd = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.url = f"http://127.0.0.1:{self.httpd.server_address[1]}/openai/v1"
        threading.Thread(target=self.httpd.serve_forever, daemon=True).start()


def _parse_body(content_type: str, body: bytes) -> dict:
    if content_type.startswith("application/json"):
        return {"json": json.loads(body)}
    message = BytesParser(policy=HTTP).parsebytes(b"Content-Type: " + content_type.encode() + b"\r\n\r\n" + body)
    fields, files = {}, []
    for part in message.iter_parts():
        name = part.get_param("name", header="content-disposition")
        if part.get_filename():
            files.append((name, part.get_content_type(), part.get_payload(decode=True)))
        else:
            fields[name] = part.get_payload(decode=True).decode()
    return {"form": fields, "files": files}


def ok(count: int):
    body = {"created": 1, "size": "1024x1024", "quality": "low", "data": [{"b64_json": B64}] * count,
            "usage": {"input_tokens": 3, "output_tokens": 5, "total_tokens": 8}}
    return 200, {"Content-Type": "application/json"}, json.dumps(body).encode()


def error(status: int, message: str, headers=None, **fields):
    body = json.dumps({"error": {"message": message, **fields}}).encode()
    return status, {"Content-Type": "application/json", **(headers or {})}, body


def sse(*events: dict):
    return b"".join(f"event: {e['type']}\ndata: {json.dumps(e)}\n\n".encode() for e in events)
