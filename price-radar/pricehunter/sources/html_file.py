# SPDX-License-Identifier: MIT
# SPDX-FileCopyrightText: 2026 巴拿拿猫 (BananaCat) · Banana.design
"""解析已保存的 HTML 快照中的 schema.org JSON-LD Product 节点。"""

from __future__ import annotations

import json
import re
from datetime import datetime
from html.parser import HTMLParser
from pathlib import Path
from typing import Any

from ..models import platform_name
from ..normalize import parse_price, parse_rating
from .base import BaseSource, SourceError


class _JsonLdParser(HTMLParser):
    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.blocks: list[str] = []
        self._active = False
        self._buffer: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        if tag.lower() != "script":
            return
        attr_map = {key.lower(): (value or "") for key, value in attrs}
        if attr_map.get("type", "").lower() == "application/ld+json":
            self._active = True
            self._buffer = []

    def handle_data(self, data: str) -> None:
        if self._active:
            self._buffer.append(data)

    def handle_endtag(self, tag: str) -> None:
        if tag.lower() == "script" and self._active:
            self.blocks.append("".join(self._buffer).strip())
            self._active = False
            self._buffer = []


def _walk(node: Any, out: list[dict[str, Any]]) -> None:
    if isinstance(node, list):
        for item in node:
            _walk(item, out)
        return
    if not isinstance(node, dict):
        return
    types = node.get("@type")
    if isinstance(types, str):
        types = [types]
    if types and "Product" in types:
        out.append(node)
    for key in ("@graph", "itemListElement", "item", "mainEntity", "hasVariant"):
        if key in node:
            _walk(node[key], out)


def _first_offer(node: dict[str, Any]) -> dict[str, Any]:
    offers = node.get("offers")
    if isinstance(offers, list):
        return next((item for item in offers if isinstance(item, dict)), {})
    return offers if isinstance(offers, dict) else {}


def _seller_name(node: dict[str, Any], offer: dict[str, Any]) -> str:
    seller = node.get("seller") or offer.get("seller")
    if isinstance(seller, dict) and seller.get("name"):
        return str(seller["name"])
    if isinstance(seller, str) and seller:
        return seller
    brand = node.get("brand")
    if isinstance(brand, dict) and brand.get("name"):
        return str(brand["name"])
    if isinstance(brand, str) and brand:
        return brand
    return "快照卖家"


def _url(node: dict[str, Any], offer: dict[str, Any]) -> str:
    url = node.get("url") or offer.get("url") or ""
    return str(url)


def _detect_platform(url: str) -> str | None:
    lower = url.lower()
    if "jd.com" in lower:
        return "jd"
    if "taobao.com" in lower or "tmall.com" in lower:
        return "taobao"
    if "yangkeduo.com" in lower or "pinduoduo.com" in lower:
        return "pdd"
    return None


def _product_id(url: str, node: dict[str, Any], index: int) -> str:
    sku = node.get("sku") or node.get("productID")
    if sku:
        return str(sku)
    match = re.search(r"(\d{5,})", url)
    if match:
        return match.group(1)
    return f"snapshot-{index + 1}"


class HtmlFileSource(BaseSource):
    name = "html"
    label = "HTML JSON-LD 快照"

    def __init__(self, html_file: str | None) -> None:
        self.html_file = Path(html_file).expanduser() if html_file else None

    def fetch_platform(self, keyword: str, platform: str, limit: int) -> list[dict[str, Any]]:
        if not self.html_file:
            raise SourceError("使用 --source html 时必须同时提供 --html-file 快照路径。")
        if not self.html_file.exists():
            raise SourceError(f"HTML 快照不存在：{self.html_file}")
        try:
            text = self.html_file.read_text(encoding="utf-8", errors="replace")
        except OSError as exc:
            raise SourceError(f"读取 HTML 快照失败：{exc}") from exc

        parser = _JsonLdParser()
        parser.feed(text)
        nodes: list[dict[str, Any]] = []
        for block in parser.blocks:
            try:
                payload = json.loads(block)
            except json.JSONDecodeError:
                continue
            _walk(payload, nodes)

        records: list[dict[str, Any]] = []
        collected_at = datetime.now().isoformat(timespec="seconds")
        for index, node in enumerate(nodes):
            name = node.get("name")
            offer = _first_offer(node)
            price = parse_price(offer.get("price") or offer.get("lowPrice"))
            if not name or price is None:
                continue
            url = _url(node, offer)
            detected = _detect_platform(url)
            if detected and detected != platform:
                continue
            rating = parse_rating((node.get("aggregateRating") or {}).get("ratingValue"))
            product_id = _product_id(url, node, index)
            list_price = parse_price(offer.get("highPrice")) or price
            if list_price < price:
                list_price = price
            records.append(
                {
                    "platform": detected or platform,
                    "title": str(name),
                    "price": f"¥{price:,.2f}",
                    "list_price": f"¥{list_price:,.2f}",
                    "coupon": "",
                    "sales": "",
                    "rating": f"{rating:.2f}" if rating > 0 else "",
                    "shop": _seller_name(node, offer),
                    "url": url,
                    "product_id": product_id,
                    "tags": ["快照解析"],
                    "history": [],
                    "collected_at": collected_at,
                }
            )

        if not records:
            raise SourceError(
                f"HTML 快照中没有属于{platform_name(platform)}的可用商品"
                "（需包含 schema.org Product 的 name 与 offers.price）。"
            )
        return records[: max(1, int(limit or 9))]
