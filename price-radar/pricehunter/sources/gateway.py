# SPDX-License-Identifier: MIT
# SPDX-FileCopyrightText: 2026 巴拿拿猫 (BananaCat) · Banana.design
"""授权 API 适配器。

直连电商前台页面抓取通常违反平台规则，也会被风控拦截。本工具的正确姿势是：
接入平台开放平台 / 授权数据服务，把检索结果映射成统一 Product。

配置方式（任选其一，未配置则 CLI 自动回落到 mock 示例源）：
    export PRICEHUNTER_JD_API="https://your-gateway.example.com/jd/search?q="
    export PRICEHUNTER_JD_TOKEN="xxxx"
    ...
网关需返回 JSON：{"items": [{...}]} 或直接返回数组，字段可通过 FIELD_MAP 覆盖。
"""

from __future__ import annotations

import json
import os
import urllib.error
import urllib.parse
import urllib.request

from ..models import Product
from ..normalize import normalize_text, parse_price, parse_rating, parse_sales
from .base import BaseSource, SourceUnavailable

ENV_API = "PRICEHUNTER_{platform}_API"
ENV_TOKEN = "PRICEHUNTER_{platform}_TOKEN"

FIELD_MAP: dict[str, dict[str, str]] = {
    "jd": {"title": "skuName", "price": "price", "shop": "shopName", "sales": "saleCount",
           "rating": "shopRating", "url": "skuUrl", "id": "skuId", "coupon": "coupon"},
    "taobao": {"title": "title", "price": "price", "shop": "shopName", "sales": "sales",
               "rating": "rating", "url": "url", "id": "itemId", "coupon": "coupon"},
    "pdd": {"title": "goodsName", "price": "minGroupPrice", "shop": "mallName", "sales": "salesTip",
            "rating": "mallRating", "url": "goodsUrl", "id": "goodsId", "coupon": "coupon"},
}

ALIASES = {
    "title": ["title", "name", "skuName", "goodsName", "itemName"],
    "price": ["price", "minGroupPrice", "salePrice", "currentPrice"],
    "shop": ["shop", "shopName", "mallName", "sellerName"],
    "sales": ["sales", "saleCount", "salesTip", "sold"],
    "rating": ["rating", "shopRating", "mallRating", "score"],
    "url": ["url", "skuUrl", "goodsUrl", "link", "detailUrl"],
    "id": ["id", "skuId", "itemId", "goodsId"],
    "coupon": ["coupon", "couponAmount", "discount"],
}


def _pick(item: dict, field: str, platform: str):
    for key in [FIELD_MAP.get(platform, {}).get(field)] + ALIASES[field]:
        if key and item.get(key) not in (None, ""):
            return item[key]
    return ""


class AuthorizedApiSource(BaseSource):
    """通过用户自己的授权网关读取检索结果，不做任何反爬绕过。"""

    name = "live"
    description = "授权 API 网关（需配置 PRICEHUNTER_<PLATFORM>_API / _TOKEN）"
    requires_auth = True

    @classmethod
    def configured_platforms(cls) -> set[str]:
        return {
            platform
            for platform in ("jd", "taobao", "pdd")
            if os.environ.get(ENV_API.format(platform=platform))
        }

    def fetch(self, keyword: str, platform: str, limit: int = 9) -> list[Product]:
        endpoint = os.environ.get(ENV_API.format(platform=platform))
        if not endpoint:
            raise SourceUnavailable(platform, "未配置授权 API，请设置 PRICEHUNTER_%s_API" % platform.upper())
        url = endpoint + urllib.parse.quote(keyword)
        request = urllib.request.Request(url, headers={"User-Agent": "PriceRadar/1.0"})
        token = os.environ.get(ENV_TOKEN.format(platform=platform))
        if token:
            request.add_header("Authorization", f"Bearer {token}")

        try:
            with urllib.request.urlopen(request, timeout=12) as response:
                payload = json.loads(response.read().decode("utf-8", "replace"))
        except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as exc:
            raise SourceUnavailable(platform, f"请求失败：{exc}") from exc

        items = payload.get("items") if isinstance(payload, dict) else payload
        if not isinstance(items, list):
            raise SourceUnavailable(platform, "返回结构不符合预期（需要数组或 {items: []}）")

        products: list[Product] = []
        for item in items[:limit]:
            if not isinstance(item, dict):
                continue
            products.append(
                Product(
                    platform=platform,
                    title=normalize_text(_pick(item, "title", platform)),
                    price=parse_price(_pick(item, "price", platform)),
                    coupon=parse_price(_pick(item, "coupon", platform)),
                    shop=normalize_text(_pick(item, "shop", platform)),
                    sales=parse_sales(_pick(item, "sales", platform)),
                    rating=parse_rating(_pick(item, "rating", platform)),
                    url=str(_pick(item, "url", platform) or ""),
                    product_id=str(_pick(item, "id", platform) or ""),
                    raw=item,
                )
            )
        return [p for p in products if p.title and p.price > 0]
