# SPDX-License-Identifier: MIT
# SPDX-FileCopyrightText: 2026 巴拿拿猫 (BananaCat) · Banana.design
"""本地演示服务：静态页面 + JSON API + SSE 采集进度。"""

from __future__ import annotations

import base64
import errno
import json
import mimetypes
import os
import re
import urllib.parse
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from typing import Any

from .models import PLATFORM_ORDER
from .normalize import normalize_platform
from .pipeline import PipelineError, run_pipeline

ROOT = Path(__file__).resolve().parent.parent
WEB_DIR = ROOT / "web"
SAMPLE_PATH = ROOT / "sample" / "sample.json"
_SAMPLE_CACHE: dict[str, Any] = {}
_MIME_OVERRIDES = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "text/javascript; charset=utf-8",
    ".json": "application/json; charset=utf-8",
    ".svg": "image/svg+xml",
    ".png": "image/png",
    ".jpg": "image/jpeg",
    ".ico": "image/x-icon",
}


def _parse_platforms(text: str) -> list[str]:
    platforms: list[str] = []
    for part in re.split(r"[,，\s]+", str(text or "")):
        part = part.strip()
        if not part:
            continue
        resolved = normalize_platform(part)
        if not resolved:
            raise ValueError(f"未知平台：{part}（可选 jd / taobao / pdd，或京东 / 淘宝 / 拼多多）")
        if resolved not in platforms:
            platforms.append(resolved)
    return platforms or list(PLATFORM_ORDER)


def _limit(value: Any, default: int = 9) -> int:
    try:
        number = int(value)
    except (TypeError, ValueError):
        return default
    return max(1, min(number, 20))


def _decode_keyword_param(value: str) -> str:
    """浏览器侧用 base64url 传关键词，避免某些代理把 URL 中的 UTF-8 误解码。"""
    if not value:
        return ""
    padded = value.replace("-", "+").replace("_", "/")
    padded += "=" * (-len(padded) % 4)
    try:
        return base64.b64decode(padded).decode("utf-8")
    except (ValueError, UnicodeDecodeError):
        return ""


def _load_sample() -> dict[str, Any]:
    if "result" in _SAMPLE_CACHE:
        return _SAMPLE_CACHE["result"]
    if SAMPLE_PATH.exists():
        try:
            result = json.loads(SAMPLE_PATH.read_text(encoding="utf-8"))
            _SAMPLE_CACHE["result"] = result
            return result
        except (OSError, json.JSONDecodeError):
            pass
    result = run_pipeline("机械键盘", list(PLATFORM_ORDER), 9, source="mock")
    _SAMPLE_CACHE["result"] = result
    return result


class PriceRadarHandler(BaseHTTPRequestHandler):
    server_version = "PriceRadar/1.0"
    default_limit = 9

    def log_message(self, format: str, *args: Any) -> None:  # noqa: A002
        return

    def _cors(self) -> None:
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")

    def _send_json(self, payload: Any, status: int = 200) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self._cors()
        self.end_headers()
        self.wfile.write(body)

    def _send_text(self, text: str, status: int = 200, content_type: str = "text/plain; charset=utf-8") -> None:
        body = text.encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self._cors()
        self.end_headers()
        self.wfile.write(body)

    def _query(self) -> dict[str, list[str]]:
        return urllib.parse.parse_qs(urllib.parse.urlparse(self.path).query)

    def do_OPTIONS(self) -> None:  # noqa: N802
        self.send_response(204)
        self._cors()
        self.send_header("Content-Length", "0")
        self.end_headers()

    def do_GET(self) -> None:  # noqa: N802
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path
        if path == "/api/health":
            self._send_json({"ok": True, "service": "pricehunter", "version": "1.0.0"})
            return
        if path == "/api/sample":
            try:
                self._send_json(_load_sample())
            except PipelineError as exc:
                self._send_json({"error": str(exc)}, status=500)
            return
        if path == "/api/collect":
            self._handle_collect()
            return
        if path == "/api/stream":
            self._handle_stream()
            return
        self._serve_static(path)

    def _collect_params(self) -> tuple[str, list[str], int]:
        query = self._query()
        encoded = (query.get("kw", [""])[0] or "").strip()
        keyword = _decode_keyword_param(encoded) or (query.get("keyword", ["机械键盘"])[0] or "机械键盘").strip()
        platforms = _parse_platforms(query.get("platforms", ["jd,taobao,pdd"])[0])
        limit = _limit(query.get("limit", [str(self.default_limit)])[0])
        return keyword, platforms, limit

    def _handle_collect(self) -> None:
        try:
            keyword, platforms, limit = self._collect_params()
            result = run_pipeline(keyword, platforms, limit, source="mock", delay=0.0)
        except (PipelineError, ValueError) as exc:
            self._send_json({"error": str(exc)}, status=400)
            return
        self._send_json(result)

    def _handle_stream(self) -> None:
        try:
            keyword, platforms, limit = self._collect_params()
        except ValueError as exc:
            self._send_json({"error": str(exc)}, status=400)
            return

        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream; charset=utf-8")
        self.send_header("Cache-Control", "no-cache, no-transform")
        self.send_header("Connection", "keep-alive")
        self.send_header("X-Accel-Buffering", "no")
        self._cors()
        self.end_headers()
        self.close_connection = True

        def send(event: str, payload: dict[str, Any]) -> None:
            chunk = f"event: {event}\ndata: {json.dumps(payload, ensure_ascii=False)}\n\n"
            self.wfile.write(chunk.encode("utf-8"))
            self.wfile.flush()

        try:
            result = run_pipeline(
                keyword,
                platforms,
                limit,
                source="mock",
                delay=0.34,
                on_stage=lambda event: send("stage", event),
            )
            send("result", result)
        except PipelineError as exc:
            send(
                "error",
                {"error": str(exc), "message": str(exc), "type": "error"},
            )
        except (BrokenPipeError, ConnectionResetError):
            return

    def _serve_static(self, path: str) -> None:
        rel = urllib.parse.unquote(path).lstrip("/") or "index.html"
        if rel.endswith("/"):
            rel += "index.html"
        root = WEB_DIR.resolve()
        candidate = (WEB_DIR / rel).resolve()
        try:
            candidate.relative_to(root)
        except ValueError:
            self._send_text("403 Forbidden", status=403)
            return
        if not candidate.is_file():
            self._send_text("404 Not Found", status=404)
            return
        suffix = candidate.suffix.lower()
        content_type = _MIME_OVERRIDES.get(
            suffix, mimetypes.guess_type(str(candidate))[0] or "application/octet-stream"
        )
        try:
            body = candidate.read_bytes()
        except OSError:
            self._send_text("500 Internal Server Error", status=500)
            return
        self.send_response(200)
        self.send_header("Content-Type", content_type)
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self._cors()
        self.end_headers()
        self.wfile.write(body)


def serve(host: str = "127.0.0.1", port: int = 8787, limit: int = 9, open_browser: bool = True) -> None:
    PriceRadarHandler.default_limit = max(1, min(int(limit), 20))
    try:
        httpd = ThreadingHTTPServer((host, port), PriceRadarHandler)
    except OSError as exc:
        if getattr(exc, "errno", None) == errno.EADDRINUSE:
            print(
                f"端口 {port} 已被占用，请使用 --port 指定其他端口，"
                f"例如：python3 -m pricehunter serve --port {port + 1}"
            )
        else:
            print(f"启动本地服务失败：{exc}")
        return
    httpd.daemon_threads = True
    url = f"http://{host}:{port}/"
    print("PriceRadar 本地演示服务已启动")
    print(f"  页面：{url}")
    print("  API ：/api/health · /api/sample · /api/collect · /api/stream")
    print("  提示：按 Ctrl+C 停止服务")
    if open_browser and os.environ.get("CI") != "true":
        try:
            webbrowser.open(url)
        except Exception:  # noqa: BLE001 - 打开浏览器失败不影响服务
            pass
    try:
        httpd.serve_forever()
    except KeyboardInterrupt:
        print("\n已停止本地服务。")
    finally:
        httpd.server_close()
