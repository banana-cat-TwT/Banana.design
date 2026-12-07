# SPDX-License-Identifier: MIT
# SPDX-FileCopyrightText: 2026 巴拿拿猫 (BananaCat) · Banana.design
"""数据源工厂。默认 auto：有授权 API 配置时走 live，否则走确定性 Mock。"""

from __future__ import annotations

from ..models import PLATFORM_ORDER
from .base import BaseSource, SourceError
from .gateway import AuthorizedApiSource
from .html_file import HtmlFileSource
from .mock import MockSource

__all__ = [
    "BaseSource",
    "SourceError",
    "AuthorizedApiSource",
    "HtmlFileSource",
    "MockSource",
    "make_source",
]


def make_source(
    name: str = "auto",
    html_file: str | None = None,
    delay: float = 0.0,
    platforms: list[str] | None = None,
) -> BaseSource:
    resolved = (name or "auto").strip().lower()
    if resolved == "auto":
        if AuthorizedApiSource.has_any_configured(platforms or PLATFORM_ORDER):
            resolved = "live"
        else:
            resolved = "mock"
    if resolved == "mock":
        return MockSource(delay=delay)
    if resolved == "live":
        return AuthorizedApiSource()
    if resolved == "html":
        return HtmlFileSource(html_file)
    raise SourceError(f"未知数据源：{name}（可选 auto / mock / live / html）")
