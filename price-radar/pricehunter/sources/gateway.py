# SPDX-License-Identifier: MIT
# SPDX-FileCopyrightText: 2026 巴拿拿猫 (BananaCat) · Banana.design
"""授权 API 网关适配器。

只访问用户自行配置的授权端点（PRICEHUNTER_<PLATFORM>_API），
不包含任何绕过反爬、验证码或登录限制的逻辑。
"""

from __future__ import annotations

import json
import os
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime
from typing import Any

from ..models import platform_name
from ..normalize import parse_history, parse_price, parse_rating, parse_sales, parse_tags
from .base import BaseSource, SourceError

ENV_KEYS = {
    "jd": "PRICEHUNTER_JD_API",
    "taobao": "PRICEHUNTER_TAOBAO_API",
    "pdd": "PRICEHUNTER_PDD_API",
}


def _pick(item: dict[str, Any], names: list[str], default: Any = None) -> Any:
    for name in names:
        if name in item and item[name] not in (None, ""):
            return item[name]
    return default


def _price_text(value: Any) -> str:
    price = parse_price(value)
    return f"¥{price:,.2f}" if price is not None else ""


def _sales_text(value: Any) -> str:
    sales = parse_sales(value)
    if sales >= 10000:
        return f"{sales / 10000:.1f}万+"
    return f"{sales}+" if sales else ""


def _rating_text(value: Any) -> str:
    rating = parse_rating(value)
    return f"{rating:.2f}" if rating > 0 else ""


class AuthorizedApiSource(BaseSource):
    name = "live"
    label = "授权 API 网关"

    def __init__(self, timeout: float = 12.0) -> None:
        self.timeout = timeout

    @staticmethod
    def has_any_configured(platforms: list[str] | None = None) -> bool:
        targets = platforms or list(ENV_KEYS.keys())
        return any(os.environ.get(ENV_KEYS[p]) for p in targets if p in ENV_KEYS)

    def _endpoint(self, platform: str) -> str:
        key = ENV_KEYS.get(platform, f"PRICEHUNTER_{platform.upper()}_API")
        endpoint = os.environ.get(key, "").strip()
        if not endpoint:
            raise SourceError(
                f"{platform_name(platform)} 未配置授权 API。请设置环境变量 {key}，"
                f"例如：export {key}='https://你的授权网关/api/search'。"
            )
        return endpoint

    def fetch_platform(self, keyword: str, platform: str, limit: int) -> list[dict[str, Any]]:
        endpoint = self._endpoint(platform)
        token = os.environ.get(f"PRICEHUNTER_{platform.upper()}_TOKEN", "").strip()
        separator = "&" if "?" in endpoint else "?"
        url = f"{endpoint}{separator}{urllib.parse.urlencode({'keyword': keyword, 'limit': limit})}"

        request = urllib.request.Request(
            url,
            headers={
                "Accept": "application/json",
                "User-Agent": "PriceRadar/1.0 (authorized-api)",
            },
        )
        if token:
            request.add_header("Authorization", f"Bearer {token}")

        try:
            with urllib.request.urlopen(request, timeout=self.timeout) as response:
                body = response.read().decode("utf-8", "replace")
        except urllib.error.HTTPError as exc:
            raise SourceError(
                f"{platform_name(platform)} 授权 API 返回 HTTP {exc.code}，请检查端点权限与 Token。"
            ) from exc
        except urllib.error.URLError as exc:
            raise SourceError(
                f"{platform_name(platform)} 授权 API 连接失败：{exc.reason}。请确认网关地址可访问。"
            ) from exc
        except TimeoutError as exc:
            raise SourceError(f"{platform_name(platform)} 授权 API 请求超时。") from exc

        try:
            payload = json.loads(body)
        except json.JSONDecodeError as exc:
            raise SourceError(
                f"{platform_name(platform)} 授权 API 返回的不是合法 JSON：{exc.msg}。"
            ) from exc

        if isinstance(payload, dict):
            items = payload.get("items") or payload.get("data") or payload.get("results")
        else:
            items = payload
        if not isinstance(items, list):
            raise SourceError(
                f"{platform_name(platform)} 授权 API 返回格式无法识别，"
                '需要 JSON 数组或 {"items": [...]}。'
            )

        records: list[dict[str, Any]] = []
        collected_at = datetime.now().isoformat(timespec="seconds")
        for index, item in enumerate(items):
            if not isinstance(item, dict):
                continue
            title = _pick(item, ["title", "name", "product_name", "goods_name"])
            price_value = _pick(item, ["price", "current_price", "sale_price"])
            if not title or price_value in (None, ""):
                continue
            price = parse_price(price_value)
            if price is None:
                continue
            list_price = parse_price(
                _pick(item, ["list_price", "origin_price", "market_price", "original_price"])
            ) or price
            coupon = parse_price(_pick(item, ["coupon", "discount", "coupon_amount"])) or 0.0
            if list_price < price:
                list_price = price
            product_id = str(
                _pick(item, ["product_id", "id", "sku", "goods_id"], f"{platform}-{index + 1}")
            )
            records.append(
                {
                    "platform": platform,
                    "title": str(title),
                    "price": _price_text(price),
                    "list_price": _price_text(list_price),
                    "coupon": _price_text(coupon) if coupon else "",
                    "sales": _sales_text(_pick(item, ["sales", "sold", "monthly_sales", "sales_count"])),
                    "rating": _rating_text(_pick(item, ["rating", "score", "rating_value"])),
                    "shop": str(
                        _pick(item, ["shop", "seller", "seller_name", "store"], "授权店铺")
                    ),
                    "url": str(_pick(item, ["url", "link", "product_url"], "")),
                    "product_id": product_id,
                    "tags": parse_tags(_pick(item, ["tags", "labels"])),
                    "history": parse_history(_pick(item, ["history", "price_history"])),
                    "collected_at": collected_at,
                }
            )

        if not records:
            raise SourceError(
                f"{platform_name(platform)} 授权 API 未返回可解析的商品（需包含 title 与 price 字段）。"
            )
        return records[: max(1, int(limit or 9))]
