# SPDX-License-Identifier: MIT
# SPDX-FileCopyrightText: 2026 巴拿拿猫 (BananaCat) · Banana.design
"""合规授权 API 采集源：Bearer Token + 字段别名映射。"""

from __future__ import annotations

import hashlib
import json
import os
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime
from typing import Any

from ..models import platform_name
from .base import BaseSource, SourceError

FIELD_ALIASES = {
    "title": ("title", "name", "item_title", "goods_name", "product_name"),
    "price": ("price", "current_price", "sale_price", "min_price"),
    "list_price": ("list_price", "original_price", "market_price", "max_price"),
    "coupon": ("coupon", "discount", "coupon_amount", "promo_amount"),
    "sales": ("sales", "sold", "sold_count", "volume", "sales_count"),
    "rating": ("rating", "score", "star", "comment_score"),
    "shop": ("shop", "seller", "shop_name", "store", "store_name"),
    "url": ("url", "link", "item_url", "detail_url"),
    "product_id": ("product_id", "id", "sku", "goods_id", "item_id"),
    "tags": ("tags", "keywords", "labels"),
}


def _pick(item: dict[str, Any], key: str, default: Any = None) -> Any:
    for alias in FIELD_ALIASES[key]:
        if alias in item and item[alias] not in (None, ""):
            return item[alias]
    return default


def _as_text(value: Any) -> str:
    if value is None:
        return ""
    if isinstance(value, (list, tuple)):
        return ",".join(str(v) for v in value)
    return str(value)


def _extract_items(payload: Any) -> list[dict[str, Any]]:
    if isinstance(payload, list):
        return [x for x in payload if isinstance(x, dict)]
    if isinstance(payload, dict):
        for key in ("items", "results", "list", "products"):
            value = payload.get(key)
            if isinstance(value, list):
                return [x for x in value if isinstance(x, dict)]
        data = payload.get("data")
        if isinstance(data, list):
            return [x for x in data if isinstance(x, dict)]
        if isinstance(data, dict):
            return _extract_items(data)
    return []


class LiveSource(BaseSource):
    """读取 PRICEHUNTER_<PLATFORM>_API / _TOKEN 的授权 JSON 接口。"""

    name = "live"

    def __init__(self, timeout: float = 15.0) -> None:
        self.timeout = timeout

    def fetch(self, keyword: str, platforms: list[str], limit: int = 9) -> list[dict[str, Any]]:
        records: list[dict[str, Any]] = []
        for platform in platforms:
            records.extend(self._fetch_platform(keyword, platform, limit))
        return records

    def _fetch_platform(self, keyword: str, platform: str, limit: int) -> list[dict[str, Any]]:
        name = platform_name(platform)
        env_key = f"PRICEHUNTER_{platform.upper()}_API"
        token_key = f"PRICEHUNTER_{platform.upper()}_TOKEN"
        endpoint = os.environ.get(env_key, "").strip()
        token = os.environ.get(token_key, "").strip()
        if not endpoint:
            raise SourceError(
                f"未配置 {name} 授权接口：请设置环境变量 {env_key}（auto 模式会自动回退到 mock）。"
            )
        if not token:
            raise SourceError(
                f"{name} 授权接口缺少令牌：请设置环境变量 {token_key}（Bearer Token）。"
            )

        parts = urllib.parse.urlsplit(endpoint)
        query = dict(urllib.parse.parse_qsl(parts.query))
        query.update({"keyword": keyword, "limit": str(limit), "platform": platform})
        url = urllib.parse.urlunsplit(
            (parts.scheme, parts.netloc, parts.path, urllib.parse.urlencode(query), parts.fragment)
        )
        request = urllib.request.Request(
            url,
            headers={
                "Authorization": f"Bearer {token}",
                "Accept": "application/json",
                "User-Agent": "PriceRadar/1.0 (+Banana.design)",
            },
        )
        try:
            with urllib.request.urlopen(request, timeout=self.timeout) as response:
                charset = response.headers.get_content_charset() or "utf-8"
                payload = json.loads(response.read().decode(charset, errors="replace"))
        except urllib.error.HTTPError as exc:
            raise SourceError(
                f"{name} 授权接口返回 HTTP {exc.code}，请检查令牌权限或接口地址（{env_key}）。"
            ) from exc
        except urllib.error.URLError as exc:
            raise SourceError(
                f"{name} 授权接口连接失败：{exc.reason}。请检查网络或 {env_key} 是否可访问。"
            ) from exc
        except (json.JSONDecodeError, UnicodeDecodeError) as exc:
            raise SourceError(f"{name} 授权接口返回内容不是合法 JSON，无法解析。") from exc

        items = _extract_items(payload)
        if not items:
            raise SourceError(
                f"{name} 授权接口未返回商品数据，请确认接口协议（items/results/data 字段）。"
            )

        collected_at = datetime.now().isoformat(timespec="seconds")
        records: list[dict[str, Any]] = []
        for item in items[: max(1, limit)]:
            title = _as_text(_pick(item, "title"))
            if not title:
                continue
            product_id = _as_text(_pick(item, "product_id")) or hashlib.sha1(
                (platform + title).encode("utf-8")
            ).hexdigest()[:12]
            price = _pick(item, "price", "")
            list_price = _pick(item, "list_price", price)
            tags_value = _pick(item, "tags", [])
            if isinstance(tags_value, str):
                tags = [t for t in tags_value.replace("，", ",").split(",") if t.strip()]
            elif isinstance(tags_value, (list, tuple)):
                tags = [str(t) for t in tags_value]
            else:
                tags = []
            records.append(
                {
                    "platform": platform,
                    "platform_name": name,
                    "title": title,
                    "price_text": _as_text(price),
                    "list_price_text": _as_text(list_price),
                    "coupon_text": _as_text(_pick(item, "coupon", "")),
                    "sales_text": _as_text(_pick(item, "sales", "")),
                    "rating_text": _as_text(_pick(item, "rating", "")),
                    "shop": _as_text(_pick(item, "shop", f"{name}店铺")),
                    "url": _as_text(_pick(item, "url", "")),
                    "product_id": product_id,
                    "tags": tags,
                    "collected_at": collected_at,
                    "source": "live",
                }
            )
        if not records:
            raise SourceError(f"{name} 授权接口返回的商品缺少标题字段，无法归一化。")
        return records
