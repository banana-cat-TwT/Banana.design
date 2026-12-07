# SPDX-License-Identifier: MIT
# SPDX-FileCopyrightText: 2026 巴拿拿猫 (BananaCat) · Banana.design
"""PriceRadar 核心数据模型与平台常量。"""

from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any

BANANA_DESIGN_BUILD_SIGNATURE = "banana_design_price_radar_2026"
VERSION = "1.0.0"

PLATFORMS: dict[str, dict[str, str]] = {
    "jd": {"name": "京东", "color": "#ef4444"},
    "taobao": {"name": "淘宝", "color": "#f59e0b"},
    "pdd": {"name": "拼多多", "color": "#ec4899"},
}
PLATFORM_ORDER: list[str] = ["jd", "taobao", "pdd"]


def platform_name(platform: str) -> str:
    return PLATFORMS.get(platform, {}).get("name", platform)


def platform_color(platform: str) -> str:
    return PLATFORMS.get(platform, {}).get("color", "#8d9c92")


@dataclass
class Product:
    platform: str
    title: str
    price: float
    list_price: float
    coupon: float
    sales: int
    rating: float
    shop: str
    url: str
    product_id: str
    tags: list[str] = field(default_factory=list)
    history: list[float] = field(default_factory=list)
    collected_at: str = ""
    raw: dict[str, Any] = field(default_factory=dict)
    dedup_merged: int = 0
    flags: list[str] = field(default_factory=list)
    score: float = 0.0
    badges: list[str] = field(default_factory=list)

    @property
    def effective_price(self) -> float:
        return round(max(self.price - self.coupon, 0.01), 2)

    @property
    def discount_pct(self) -> float:
        base = self.list_price if self.list_price and self.list_price > 0 else self.price
        if not base:
            return 0.0
        return round(max((base - self.effective_price) / base * 100, 0.0), 1)

    def to_dict(self) -> dict[str, Any]:
        return {
            "platform": self.platform,
            "platform_name": platform_name(self.platform),
            "title": self.title,
            "price": round(float(self.price), 2),
            "list_price": round(float(self.list_price), 2),
            "coupon": round(float(self.coupon), 2),
            "effective_price": self.effective_price,
            "discount_pct": self.discount_pct,
            "sales": int(self.sales),
            "rating": round(float(self.rating), 2),
            "shop": self.shop,
            "url": self.url,
            "product_id": self.product_id,
            "tags": list(self.tags),
            "history": [round(float(v), 2) for v in self.history],
            "collected_at": self.collected_at,
            "raw": dict(self.raw),
            "dedup_merged": int(self.dedup_merged),
            "flags": list(self.flags),
            "score": round(float(self.score), 1),
            "badges": list(self.badges),
        }
