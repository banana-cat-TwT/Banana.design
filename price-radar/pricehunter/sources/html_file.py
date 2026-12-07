# SPDX-License-Identifier: MIT
# SPDX-FileCopyrightText: 2026 巴拿拿猫 (BananaCat) · Banana.design
"""HTML 快照适配器：解析用户自行保存的商品页 JSON-LD。

适合合规验证与离线审计：不发起真实请求、不绕过风控，只把已授权页面中的
schema.org 结构化数据映射为 Product。
"""

from __future__ import annotations

import json
import re
from pathlib import Path

from ..models import Product
from ..normalize import normalize_text, parse_price, parse_rating
from .base import BaseSource, SourceError

_JSONLD_RE = re.compile(
    r'<script[^>]+type=["\']application/ld\+json["\'][^>]*>(.*?)</script>',
    re.IGNORECASE | re.DOTALL,
)


def _walk_products(node) -> list[dict]:
    found: list[dict] = []
    if isinstance(node, dict):
        node_type = node.get("@type")
        types = node_type if isinstance(node_type, list) else [node_type]
        if any(str(t).lower() == "product" for t in types):
            found.append(node)
        for value in node.values():
            found.extend(_walk_products(value))
    elif isinstance(node, list):
        for item in node:
            found.extend(_walk_products(item))
    return found


def _offer_price(product: dict) -> tuple[float, float | None, str]:
    offers = product.get("offers") or {}
    if isinstance(offers, list):
        offers = offers[0] if offers else {}
    price = parse_price(offers.get("price") or offers.get("lowPrice") or 0)
    list_price = parse_price(offers.get("highPrice") or 0) or None
    seller = offers.get("seller") or {}
    shop = seller.get("name", "") if isinstance(seller, dict) else ""
    return price, list_price, normalize_text(shop)


class HtmlSnapshotSource(BaseSource):
    name = "html"
    description = "解析本地保存的商品页 JSON-LD 快照（合规、可审计）"

    def __init__(self, path: str):
        self.path = Path(path)

    def fetch(self, keyword: str, platform: str, limit: int = 9) -> list[Product]:
        if not self.path.exists():
            raise SourceError(f"快照文件不存在: {self.path}")
        html = self.path.read_text(encoding="utf-8", errors="replace")
        nodes: list[dict] = []
        for match in _JSONLD_RE.findall(html):
            try:
                nodes.extend(_walk_products(json.loads(match.strip())))
            except json.JSONDecodeError:
                continue
        if not nodes:
            raise SourceError("未在 HTML 中找到 schema.org Product 结构化数据")

        products: list[Product] = []
        for index, node in enumerate(nodes[:limit]):
            price, list_price, shop = _offer_price(node)
            if not node.get("name") or price <= 0:
                continue
            rating = parse_rating((node.get("aggregateRating") or {}).get("ratingValue", 0))
            offers = node.get("offers") or {}
            if isinstance(offers, list):
                offers = offers[0] if offers else {}
            url = str(node.get("url") or offers.get("url") or "")
            products.append(
                Product(
                    platform=platform,
                    title=normalize_text(str(node.get("name"))),
                    price=price,
                    list_price=list_price,
                    shop=shop or "页面店铺",
                    sales=0,
                    rating=rating,
                    url=url,
                    product_id=str(node.get("sku") or node.get("@id") or f"html-{index}"),
                    raw=node,
                )
            )
        return products
