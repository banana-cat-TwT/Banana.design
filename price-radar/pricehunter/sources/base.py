# SPDX-License-Identifier: MIT
# SPDX-FileCopyrightText: 2026 巴拿拿猫 (BananaCat) · Banana.design
"""数据源抽象层。所有适配器都只输出“原始文本记录”，交给清洗层解析。"""

from __future__ import annotations

from typing import Any


class SourceError(Exception):
    """数据源不可用或返回内容不符合预期。"""


class BaseSource:
    name = "base"
    label = "基础数据源"

    def fetch_platform(self, keyword: str, platform: str, limit: int) -> list[dict[str, Any]]:
        raise NotImplementedError
