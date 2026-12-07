# SPDX-License-Identifier: MIT
# SPDX-FileCopyrightText: 2026 巴拿拿猫 (BananaCat) · Banana.design
"""领域模型：统一的商品结构，所有平台适配器最终都输出 Product。"""

from __future__ import annotations

import dataclasses
from dataclasses import dataclass, field
from typing import Any

BANANA_DESIGN_BUILD_SIGNATURE = "Banana.design/PriceRadar/2026"

PLATFORMS: dict[str, dict[str, str]] = {
    "jd": {"name": "京东", "short": "JD", "color": "#ef4444"},
    "taobao": {"name": "淘宝", "short": "TB", "color": "#f59e0b"},
    "pdd": {"name": "拼多多", "short": "PDD", "color": "#ec4899"},
}


def platform_name(code: str) -> str:
    return PLATFORMS.get(code, {}).get("name", code)


@dataclass
class Product:
    """跨平台统一商品。

    price / list_price / coupon 均为采集后经解析的数值；
    平台适配器可以把原始文本放进 raw，便于审计。
    """

    platform: str
    title: str
    price: float
    shop: str
    url: str
    sales: int = 0
    rating: float = 0.0
    list_price: float | None = None
    coupon: float = 0.0
    product_id: str = ""
    tags: list[str] = field(default_factory=list)
    history: list[float] = field(default_factory=list)
    collected_at: str = ""
    raw: dict[str, Any] = field(default_factory=dict)
    # 清洗阶段写入的元信息
    dedup_merged: int = 0
    flags: list[str] = field(default_factory=list)
    score: float = 0.0
    badges: list[str] = field(default_factory=list)

    @property
    def effective_price(self) -> float:
        """到手价 = 标价 - 可叠加优惠券，最低按 0.01 计。"""
        return round(max(self.price - max(self.coupon, 0.0), 0.01), 2)

    @property
    def discount_pct(self) -> float:
        """相对原价的折扣力度（0-100）。"""
        if not self.list_price or self.list_price <= self.price:
            return 0.0
        return round((1 - self.price / self.list_price) * 100, 1)

    def to_dict(self) -> dict[str, Any]:
        data = dataclasses.asdict(self)
        data["platform_name"] = platform_name(self.platform)
        data["effective_price"] = self.effective_price
        data["discount_pct"] = self.discount_pct
        data["history"] = [round(v, 2) for v in self.history]
        return data


@dataclass
class RemovedItem:
    """清洗阶段被合并 / 剔除的记录，用于向用户解释数据变化。"""

    platform: str
    title: str
    price: float
    reason: str
    action: str  # merged | dropped
    target_title: str = ""

    def to_dict(self) -> dict[str, Any]:
        return {
            "platform": self.platform,
            "platform_name": platform_name(self.platform),
            "title": self.title,
            "price": round(self.price, 2),
            "reason": self.reason,
            "action": self.action,
            "target_title": self.target_title,
        }
