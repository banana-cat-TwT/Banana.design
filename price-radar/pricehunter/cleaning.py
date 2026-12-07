# SPDX-License-Identifier: MIT
# SPDX-FileCopyrightText: 2026 巴拿拿猫 (BananaCat) · Banana.design
"""标题清洗、同店去重、异常价格剔除与评分补全。"""

from __future__ import annotations

import re
import statistics
from collections import defaultdict
from typing import Any

from .models import Product, platform_name
from .normalize import (
    parse_history,
    parse_price,
    parse_rating,
    parse_sales,
    parse_tags,
)

PROMO_WORDS = [
    "官方正品",
    "官方旗舰",
    "旗舰店",
    "自营",
    "包邮",
    "限时",
    "特价",
    "秒杀",
    "新品",
    "赠品",
    "优惠",
    "直降",
    "补贴",
    "正品",
]

_BRACKET_RE = re.compile(r"[【\[]([^】\]]*)[】\]]")
_CJK_RE = re.compile(r"[\u4e00-\u9fff]")
_LATIN_RE = re.compile(r"[a-z0-9]+")


def clean_title(title: Any) -> str:
    """去掉促销性方括号内容并压缩空白，保留商品主体标题。"""

    def _replace(match: re.Match[str]) -> str:
        inner = match.group(1)
        if any(word in inner for word in PROMO_WORDS):
            return ""
        return match.group(0)

    text = _BRACKET_RE.sub(_replace, str(title or ""))
    text = re.sub(r"\s+", " ", text).strip(" -_|·")
    return text


def normalize_title(title: Any) -> str:
    """生成用于相似度比较的标题指纹：去括号、促销词和标点。"""
    text = clean_title(title).lower()
    text = re.sub(r"[（(【\[][^）)】\]]*[）)】\]]", "", text)
    text = re.sub(r"[^0-9a-z\u4e00-\u9fff]+", "", text)
    for word in PROMO_WORDS:
        text = text.replace(word, "")
    return text


def _title_tokens(normalized: str) -> set[str]:
    tokens: set[str] = set(_LATIN_RE.findall(normalized))
    chars = _CJK_RE.findall(normalized)
    for index in range(len(chars) - 1):
        bigram = chars[index] + chars[index + 1]
        tokens.add(bigram)
    return tokens


def title_similarity(left: str, right: str) -> float:
    a = _title_tokens(left)
    b = _title_tokens(right)
    if not a or not b:
        return 0.0
    return len(a & b) / len(a | b)


def _price_close(left: float, right: float) -> bool:
    if left <= 0 or right <= 0:
        return False
    return min(left, right) / max(left, right) >= 0.6


def _to_product(raw: dict[str, Any]) -> Product:
    price = parse_price(raw.get("price"))
    if price is None or price <= 0:
        raise ValueError("价格字段缺失或无法解析")
    title = clean_title(raw.get("title"))
    if not title:
        raise ValueError("商品标题为空")
    coupon = parse_price(raw.get("coupon")) or 0.0
    list_price = parse_price(raw.get("list_price")) or price
    if list_price < price:
        list_price = price
    return Product(
        platform=str(raw.get("platform") or ""),
        title=title,
        price=price,
        list_price=list_price,
        coupon=coupon,
        sales=parse_sales(raw.get("sales")),
        rating=parse_rating(raw.get("rating")),
        shop=str(raw.get("shop") or "未知店铺"),
        url=str(raw.get("url") or ""),
        product_id=str(raw.get("product_id") or ""),
        tags=parse_tags(raw.get("tags")),
        history=parse_history(raw.get("history")),
        collected_at=str(raw.get("collected_at") or ""),
        raw=raw,
    )


def _merge_into(target: Product, extra: Product) -> None:
    target.sales = max(target.sales, extra.sales)
    if extra.rating > 0:
        target.rating = max(target.rating, extra.rating)
    target.dedup_merged += 1 + extra.dedup_merged
    if extra.tags:
        for tag in extra.tags:
            if tag not in target.tags:
                target.tags.append(tag)


def clean_records(
    raw_records: list[dict[str, Any]],
) -> tuple[list[Product], list[dict[str, Any]], dict[str, int]]:
    """执行完整清洗流程，返回 (保留商品, 移除记录, 统计)。"""
    removed: list[dict[str, Any]] = []
    invalid_count = 0
    parsed: list[Product] = []

    for raw in raw_records:
        try:
            parsed.append(_to_product(raw))
        except (ValueError, TypeError):
            invalid_count += 1
            removed.append(
                {
                    "platform": str(raw.get("platform") or ""),
                    "platform_name": platform_name(str(raw.get("platform") or "")),
                    "title": str(raw.get("title") or "（无标题）"),
                    "price": None,
                    "shop": str(raw.get("shop") or ""),
                    "action": "dropped",
                    "reason": "字段缺失或无法解析，已按无效记录剔除",
                }
            )

    # 同平台同店铺去重：价格升序处理，保留最低价为主记录。
    groups: dict[tuple[str, str], list[Product]] = defaultdict(list)
    for product in parsed:
        groups[(product.platform, product.shop)].append(product)

    kept: list[Product] = []
    merged_count = 0
    for items in groups.values():
        clusters: list[Product] = []
        for product in sorted(items, key=lambda item: item.effective_price):
            fingerprint = normalize_title(product.title)
            target: Product | None = None
            for candidate in clusters:
                if (
                    title_similarity(fingerprint, normalize_title(candidate.title)) >= 0.82
                    and _price_close(candidate.effective_price, product.effective_price)
                ):
                    target = candidate
                    break
            if target is not None:
                _merge_into(target, product)
                merged_count += 1
                kept_price = target.effective_price
                removed.append(
                    {
                        "platform": product.platform,
                        "platform_name": platform_name(product.platform),
                        "title": product.title,
                        "price": product.effective_price,
                        "shop": product.shop,
                        "action": "merged",
                        "reason": (
                            f"同店重复铺货，已合并到该店最低价 ¥{kept_price:.2f} 的同款商品"
                        ),
                    }
                )
            else:
                clusters.append(product)
        kept.extend(clusters)

    # 异常价格剔除：低于平台中位数 12% 或高于 6 倍。
    by_platform: dict[str, list[Product]] = defaultdict(list)
    for product in kept:
        by_platform[product.platform].append(product)

    survivors: list[Product] = []
    outlier_count = 0
    for platform, items in by_platform.items():
        median = statistics.median([item.effective_price for item in items]) if items else 0
        for product in items:
            price = product.effective_price
            reason = ""
            if median > 0 and price < median * 0.12:
                reason = f"疑似配件/低价引流款（仅为平台中位价 ¥{median:.2f} 的 {price / median * 100:.1f}%）"
            elif median > 0 and price > median * 6:
                reason = f"疑似套装/异常高价（超过平台中位价 ¥{median:.2f} 的 6 倍）"
            if reason:
                outlier_count += 1
                removed.append(
                    {
                        "platform": product.platform,
                        "platform_name": platform_name(product.platform),
                        "title": product.title,
                        "price": round(price, 2),
                        "shop": product.shop,
                        "action": "dropped",
                        "reason": reason,
                    }
                )
            else:
                survivors.append(product)

    # 评分缺失用平台中位数补全并打标。
    ratings_by_platform: dict[str, list[float]] = defaultdict(list)
    for product in survivors:
        if product.rating > 0:
            ratings_by_platform[product.platform].append(product.rating)
    all_valid = [value for values in ratings_by_platform.values() for value in values]
    fallback = statistics.median(all_valid) if all_valid else 4.7
    for product in survivors:
        if product.rating <= 0:
            values = ratings_by_platform.get(product.platform)
            product.rating = round(statistics.median(values) if values else fallback, 2)
            product.flags.append("评分缺失，已用平台中位数补全")

    survivors.sort(key=lambda item: item.effective_price)
    stats = {
        "raw_count": len(raw_records),
        "duplicate_removed": merged_count,
        "outlier_removed": outlier_count,
        "invalid_removed": invalid_count,
    }
    return survivors, removed, stats
