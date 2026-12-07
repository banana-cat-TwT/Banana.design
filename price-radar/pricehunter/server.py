# SPDX-License-Identifier: MIT
# SPDX-FileCopyrightText: 2026 巴拿拿猫 (BananaCat) · Banana.design
"""本地演示服务：静态网页 + JSON API + SSE 实时采集事件。"""

from __future__ import annotations

import json
import mimetypes
import threading
import urllib.parse
import webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from .models import PLATFORMS
from .pipeline import CollectionError, run
from .sources.mock import MockSource

WEB_ROOT = Path(__file__).resolve().parent.parent / "web"
SAMPLE_KEYWORD = "机械键盘"
API_DELAY = 0.34


class PriceRadarHandler(BaseHTTPRequestHandler):
    server_version = "PriceRadar/1.0"

    def log_message(self, fmt: str, *args) -> None:  # 保持终端清爽
        if self.path.startswith("/api/"):
            return
        super().log_message(fmt, *args)

    # ---------- 响应工具 ----------
    def _cors(self) -> None:
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")

    def _json(self, payload: dict, status: int = 200) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self._cors()
        self.end_headers()
        self.wfile.write(body)

    def _error(self, message: str, status: int = 400) -> None:
        self._json({"ok": False, "error": message}, status=status)

    # ---------- 路由 ----------
    def do_OPTIONS(self) -> None:  # noqa: N802
        self.send_response(204)
        self._cors()
        self.end_headers()

    def do_GET(self) -> None:  # noqa: N802
        parsed = urllib.parse.urlparse(self.path)
        path = parsed.path
        query = urllib.parse.parse_qs(parsed.query)

        if path == "/api/health":
            return self._json({"ok": True, "version": "1.0.0", "source": "mock"})
        if path == "/api/sample":
            return self._handle_sample(query)
        if path == "/api/collect":
            return self._handle_collect(query)
        if path == "/api/stream":
            return self._handle_stream(query)
        if path.startswith("/api/"):
            return self._error("接口不存在", 404)
        return self._serve_static(path)

    def _params(self, query: dict) -> tuple[str, list[str], int]:
        keyword = (query.get("keyword") or [""])[0].strip()
        if not keyword:
            raise ValueError("请输入搜索关键词")
        if len(keyword) > 40:
            raise ValueError("关键词不能超过 40 个字符")
        raw_platforms = (query.get("platforms") or ["jd,taobao,pdd"])[0]
        platforms: list[str] = []
        for token in raw_platforms.split(","):
            code = token.strip()
            if code in PLATFORMS and code not in platforms:
                platforms.append(code)
        if not platforms:
            raise ValueError("至少选择一个有效平台")
        try:
            limit = int((query.get("limit") or [str(getattr(self.server, "default_limit", 9))])[0])
        except ValueError:
            limit = getattr(self.server, "default_limit", 9)
        limit = max(3, min(limit, 15))
        return keyword, platforms, limit

    def _handle_sample(self, query: dict) -> None:
        keyword = (query.get("keyword") or [SAMPLE_KEYWORD])[0].strip() or SAMPLE_KEYWORD
        try:
            result = run(keyword=keyword, platforms=list(PLATFORMS), limit=9,
                         source=MockSource(delay=0), source_name="mock")
        except CollectionError as exc:
            return self._error(str(exc), 500)
        result["meta"]["demo"] = True
        self._json(result)

    def _handle_collect(self, query: dict) -> None:
        try:
            keyword, platforms, limit = self._params(query)
            result = run(keyword=keyword, platforms=platforms, limit=limit,
                         source=MockSource(delay=0), source_name="mock")
        except ValueError as exc:
            return self._error(str(exc))
        except CollectionError as exc:
            return self._error(str(exc), 500)
        self._json(result)

    def _handle_stream(self, query: dict) -> None:
        try:
            keyword, platforms, limit = self._params(query)
        except ValueError as exc:
            return self._error(str(exc))

        self.send_response(200)
        self.send_header("Content-Type", "text/event-stream; charset=utf-8")
        self.send_header("Cache-Control", "no-cache")
        self.send_header("Connection", "close")
        self._cors()
        self.end_headers()

        def send(event: str, payload: dict) -> None:
            chunk = f"event: {event}\ndata: {json.dumps(payload, ensure_ascii=False)}\n\n"
            self.wfile.write(chunk.encode("utf-8"))
            self.wfile.flush()

        def on_event(event: dict) -> None:
            send("stage", event)

        try:
            result = run(
                keyword=keyword,
                platforms=platforms,
                limit=limit,
                source=MockSource(delay=API_DELAY),
                source_name="mock",
                on_event=on_event,
            )
            send("result", result)
        except (CollectionError, BrokenPipeError, ConnectionResetError) as exc:
            try:
                send("error", {"message": str(exc)})
            except (BrokenPipeError, ConnectionResetError):
                pass
        finally:
            self.close_connection = True

    def _serve_static(self, path: str) -> None:
        relative = path.lstrip("/") or "index.html"
        target = (WEB_ROOT / relative).resolve()
        try:
            target.relative_to(WEB_ROOT)
        except ValueError:
            return self._error("禁止访问", 403)
        if target.is_dir():
            target = target / "index.html"
        if not target.exists():
            return self._error("页面不存在", 404)
        content = target.read_bytes()
        mime, _ = mimetypes.guess_type(str(target))
        if target.suffix in (".js",):
            mime = "text/javascript; charset=utf-8"
        elif target.suffix in (".html",):
            mime = "text/html; charset=utf-8"
        elif target.suffix in (".css",):
            mime = "text/css; charset=utf-8"
        elif target.suffix in (".json",):
            mime = "application/json; charset=utf-8"
        self.send_response(200)
        self.send_header("Content-Type", mime or "application/octet-stream")
        self.send_header("Content-Length", str(len(content)))
        self.send_header("Cache-Control", "no-store")
        self._cors()
        self.end_headers()
        self.wfile.write(content)


class PriceRadarServer(ThreadingHTTPServer):
    daemon_threads = True
    allow_reuse_address = True


def serve(host: str = "127.0.0.1", port: int = 8787, open_browser: bool = True, limit: int = 9) -> int:
    if not WEB_ROOT.exists():
        print(f"找不到网页目录: {WEB_ROOT}")
        return 2
    try:
        server = PriceRadarServer((host, port), PriceRadarHandler)
    except OSError as exc:
        print(f"无法启动服务（端口 {port} 可能被占用）：{exc}")
        return 2
    server.default_limit = limit
    url = f"http://{host}:{port}/"
    print()
    print("  PRICE RADAR · 演示服务已启动")
    print(f"  网页   {url}")
    print(f"  API    {url}api/collect?keyword=%E6%9C%BA%E6%A2%B0%E9%94%AE%E7%9B%98")
    print("  按 Ctrl+C 停止")
    print()
    if open_browser:
        threading.Timer(0.8, lambda: webbrowser.open(url)).start()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\n  已停止。")
    finally:
        server.server_close()
    return 0
