# SPDX-License-Identifier: MIT
# SPDX-FileCopyrightText: 2026 巴拿拿猫 (BananaCat) · Banana.design
"""采集层基类：所有平台适配器实现 fetch(keyword, platform, limit)。"""

from __future__ import annotations

from ..models import Product


class SourceError(RuntimeError):
    """采集失败时抛出，pipeline 会把它转换成用户可读的错误。"""


class BaseSource:
    name = "base"
    description = ""
    requires_auth = False

    def fetch(self, keyword: str, platform: str, limit: int = 9) -> list[Product]:
        raise NotImplementedError

    def close(self) -> None:  # pragma: no cover - 预留资源释放钩子
        pass


class SourceUnavailable(SourceError):
    def __init__(self, platform: str, message: str):
        super().__init__(message)
        self.platform = platform
