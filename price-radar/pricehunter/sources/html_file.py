# SPDX-License-Identifier: MIT
# SPDX-FileCopyrightText: 2026 巴拿拿猫 (BananaCat) · Banana.design
"""本地快照采集源：解析 application/ld+json 中的 Product 节点。"""

from __future__ import annotations

import hashlib
import json
from datetime import datetime
from html.parser import HTMLParser
from typing import Any

from ..models import PLATFORMS, platform_name
from .base import BaseSource, SourceError


class _JsonLdCollector(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.blocks: list[str] = []
        self._in_ld = False
        self._buffer: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag.lower() != "script":
            return
        attr = dict(attrs)
        if (attr.get("type") or "").lower().strip() == "application/ld+json":
            self._in_ld = True
            self._buffer = []

    def handle_data(self, data: str) -> None:
        if self._in_ld:
            self._buffer.append(data)

    def handle_endtag(self, tag: str) -> None:
        if tag.lower() == "script" and self._in_ld:
            self.blocks.append("".join(self._buffer))
            self._in_ld = False
            self._buffer = []


def _iter_products(node: Any):
    if isinstance(node, list):
        for entry in node:
            yield from _iter_products(entry)
        return
    if not isinstance(node, dict):
        return
    node_type = node.get("@type")
    types = node_type if isinstance(node_type, list) else [node_type]
    if "Product" in types:
        yield node
        return
    for value in node.values():
        if isinstance(value, (dict, list)):
            yield from _iter_products(value)


def _infer_platform(url: str) -> str:
    text = (url or "").lower()
    if "yangkeduo" in text or "pinduoduo" in text or "pdd" in text:
        return "pdd"
    if "taobao" in text or "tmall" in text:
        return "taobao"
    return "jd"


def _default_url(platform: str, product_id: str) -> str:
    if platform == "jd":
        return f"https://item.jd.com/{product_id}.html"
    if platform == "taobao":
        return f"https://item.taobao.com/item.htm?id={product_id}"
    return f"https://mobile.yangkeduo.com/goods.html?goods_id={product_id}"


def _as_text(value: Any) -> str:
    if value is None:
        return ""
    if isinstance(value, (dict, list)):
        return ""
    return str(value)


def _as_rating(node: dict[str, Any]) -> str:
    rating = node.get("aggregateRating")
    if isinstance(rating, list):
        rating = rating[0] if rating else {}
    if not isinstance(rating, dict):
        return ""
    return _as_text(rating.get("ratingValue"))


class HtmlFileSource(BaseSource):
    """从本地 HTML 快照解析 JSON-LD Product（合规的静态快照方案）。"""

    name = "html"

    def __init__(self, path: str) -> None:
        self.path = path

    def fetch(self, keyword: str, platforms: list[str], limit: int = 9) -> list[dict[str, Any]]:
        try:
            with open(self.path, "r", encoding="utf-8", errors="replace") as handle:
                document = handle.read()
        except FileNotFoundError as exc:
            raise SourceError(f"快照文件不存在：{self.path}") from exc
        except OSError as exc:
            raise SourceError(f"无法读取快照文件：{self.path}（{exc}）") from exc

        collector = _JsonLdCollector()
        collector.feed(document)
        products: list[dict[str, Any]] = []
        for block in collector.blocks:
            try:
                payload = json.loads(block)
            except json.JSONDecodeError:
                continue
            products.extend(_iter_products(payload))

        collected_at = datetime.now().isoformat(timespec="seconds")
        records: list[dict[str, Any]] = []
        for node in products:
            title = _as_text(node.get("name"))
            if not title:
                continue
            offers = node.get("offers")
            if isinstance(offers, list):
                offers = offers[0] if offers else {}
            if not isinstance(offers, dict):
                offers = {}
            url = _as_text(offers.get("url")) or _as_text(node.get("url"))
            platform = _as_text(node.get("platform")).lower() or _infer_platform(url)
            if platform not in PLATFORMS:
                platform = _infer_platform(url)
            product_id = (
                _as_text(node.get("sku"))
                or _as_text(node.get("productID"))
                or _as_text(node.get("mpn"))
                or hashlib.sha1((platform + title).encode("utf-8")).hexdigest()[:12]
            )
            if not url:
                url = _default_url(platform, product_id)
            price = offers.get("price", offers.get("lowPrice", ""))
            brand = node.get("brand")
            if isinstance(brand, dict):
                brand = brand.get("name")
            brand = _as_text(brand)
            shop = _as_text(offers.get("seller")) or (f"{brand}官方旗舰店" if brand else "快照店铺")
            keywords = node.get("keywords") or node.get("category") or ""
            tags = [t for t in str(keywords).replace("，", ",").split(",") if t.strip()]
            records.append(
                {
                    "platform": platform,
                    "platform_name": platform_name(platform),
                    "title": title,
                    "price_text": _as_text(price),
                    "list_price_text": _as_text(price),
                    "coupon_text": "",
                    "sales_text": "",
                    "rating_text": _as_rating(node),
                    "shop": shop,
                    "url": url,
                    "product_id": product_id,
                    "tags": tags,
                    "collected_at": collected_at,
                    "history_factor": None,
                    "source": "html",
                }
            )

        filtered = [r for r in records if r["platform"] in platforms]
        if not filtered:
            if records:
                raise SourceError(
                    f"快照中的商品平台与请求平台不匹配（快照：{sorted({r['platform'] for r in records})}）。"
                )
            raise SourceError("未在快照中找到 JSON-LD Product 数据，请确认 HTML 结构。")
        return filtered[: max(1, limit)]
