# SPDX-License-Identifier: MIT
# SPDX-FileCopyrightText: 2026 巴拿拿猫 (BananaCat) · Banana.design
"""PriceRadar 数据模型与平台元数据。"""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from typing import Any

VERSION = "1.0.0"
BANANA_DESIGN_BUILD_SIGNATURE = "banana_design_pricehunter_2026"

PLATFORM_ORDER = ["jd", "taobao", "pdd"]

PLATFORMS: dict[str, dict[str, str]] = {
    "jd": {"name": "京东", "color": "#ef4444", "ansi": "91"},
    "taobao": {"name": "淘宝", "color": "#f59e0b", "ansi": "33"},
    "pdd": {"name": "拼多多", "color": "#ec4899", "ansi": "95"},
}

PLATFORM_ALIASES = {
    "jd": "jd",
    "jingdong": "jd",
    "京东": "jd",
    "taobao": "taobao",
    "tmall": "taobao",
    "淘宝": "taobao",
    "天猫": "taobao",
    "pdd": "pdd",
    "pinduoduo": "pdd",
    "拼多多": "pdd",
}


def resolve_platforms(raw: str | None) -> list[str]:
    """把逗号分隔的平台别名解析为平台 key 列表。"""
    if not raw:
        return list(PLATFORM_ORDER)
    parts = [p for p in re.split(r"[,，\s]+", str(raw).strip()) if p]
    resolved: list[str] = []
    for part in parts:
        key = PLATFORM_ALIASES.get(part.lower()) or PLATFORM_ALIASES.get(part)
        if key is None:
            raise ValueError(
                f"未知平台: {part}（可选：京东/淘宝/拼多多 或 jd/taobao/pdd）"
            )
        if key not in resolved:
            resolved.append(key)
    if not resolved:
        raise ValueError("未指定有效平台（可选：京东/淘宝/拼多多）")
    return resolved


def platform_name(key: str) -> str:
    return PLATFORMS.get(key, {}).get("name", key)


def platform_color(key: str) -> str:
    return PLATFORMS.get(key, {}).get("color", "#9ca3af")


@dataclass
class Product:
    """清洗后的标准商品。"""

    platform: str
    title: str
    price: float
    list_price: float
    coupon: float
    sales: int
    rating: float | None
    shop: str
    url: str
    product_id: str
    tags: list[str] = field(default_factory=list)
    history: list[float] = field(default_factory=list)
    collected_at: str = ""
    raw: dict[str, Any] = field(default_factory=dict)
    dedup_merged: bool = False
    flags: list[str] = field(default_factory=list)
    score: float = 0.0
    badges: list[str] = field(default_factory=list)

    @property
    def effective_price(self) -> float:
        """到手价 = max(售价 - 优惠券, 0.01)。"""
        return round(max(self.price - self.coupon, 0.01), 2)

    @property
    def platform_name(self) -> str:
        return platform_name(self.platform)

    def to_dict(self) -> dict[str, Any]:
        return {
            "platform": self.platform,
            "platform_name": self.platform_name,
            "title": self.title,
            "price": round(self.price, 2),
            "list_price": round(self.list_price, 2),
            "coupon": round(self.coupon, 2),
            "effective_price": self.effective_price,
            "sales": int(self.sales),
            "rating": None if self.rating is None else round(self.rating, 2),
            "shop": self.shop,
            "url": self.url,
            "product_id": self.product_id,
            "tags": list(self.tags),
            "history": [round(x, 2) for x in self.history],
            "collected_at": self.collected_at,
            "raw": dict(self.raw),
            "dedup_merged": self.dedup_merged,
            "flags": list(self.flags),
            "score": round(self.score, 1),
            "badges": list(self.badges),
        }
