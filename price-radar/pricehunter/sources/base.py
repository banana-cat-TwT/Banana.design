# SPDX-License-Identifier: MIT
# SPDX-FileCopyrightText: 2026 巴拿拿猫 (BananaCat) · Banana.design
"""采集源基类与异常。"""

from __future__ import annotations

from typing import Any


class SourceError(RuntimeError):
    """采集源错误，消息为可直接展示的中文。"""


class BaseSource:
    """采集源接口：返回未归一化的原始记录列表。"""

    name = "base"

    def fetch(self, keyword: str, platforms: list[str], limit: int = 9) -> list[dict[str, Any]]:
        raise NotImplementedError
