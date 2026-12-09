# SPDX-License-Identifier: MIT
# SPDX-FileCopyrightText: 2026 巴拿拿猫 (BananaCat) · Banana.design
"""清洗：去无效、同店同款合并、异常剔除、评分补全与排序。"""

from __future__ import annotations

from collections import defaultdict
from statistics import median
from typing import Any

from .models import Product, platform_name
from .normalize import jaccard

DEDUP_JACCARD = 0.82
DEDUP_RATIO_LOW = 0.6
DEDUP_RATIO_HIGH = 1.6
LOW_OUTLIER_RATIO = 0.12
HIGH_OUTLIER_RATIO = 6.0


def _removed_entry(product: Product, reason: str, stage: str) -> dict[str, Any]:
    return {
        "platform": product.platform,
        "platform_name": platform_name(product.platform),
        "title": product.title,
        "price": round(product.price, 2),
        "effective_price": product.effective_price,
        "shop": product.shop,
        "url": product.url,
        "reason": reason,
        "stage": stage,
    }


def _weighted_rating(left: Product, right: Product) -> float | None:
    pairs = []
    if left.rating is not None:
        pairs.append((left.rating, max(left.sales, 1)))
    if right.rating is not None:
        pairs.append((right.rating, max(right.sales, 1)))
    if not pairs:
        return None
    total_weight = sum(weight for _, weight in pairs)
    return round(sum(value * weight for value, weight in pairs) / total_weight, 2)


def _merge_into(kept: Product, merged: Product) -> None:
    merged_rating = _weighted_rating(kept, merged)
    kept.sales = int(kept.sales + merged.sales)
    if merged_rating is not None:
        kept.rating = merged_rating
    kept.dedup_merged = True
    if "同款合并" not in kept.flags:
        kept.flags.append("同款合并")


def clean_products(products: list[Product]) -> tuple[list[Product], list[dict[str, Any]], dict[str, int]]:
    """执行清洗并返回 (清洗后商品, 移除记录, 统计)。"""
    removed: list[dict[str, Any]] = []
    invalid_removed = 0
    duplicate_removed = 0
    outlier_removed = 0

    valid: list[Product] = []
    for product in products:
        if not product.title or product.price <= 0 or product.effective_price <= 0 or not product.url:
            removed.append(_removed_entry(product, "缺少标题/价格/链接等必要字段", "invalid"))
            invalid_removed += 1
            continue
        valid.append(product)

    # 同平台同店同款去重：Jaccard >= 0.82 且价格比 0.6~1.6，保留更便宜者
    groups: dict[tuple[str, str], list[Product]] = defaultdict(list)
    for product in valid:
        groups[(product.platform, product.shop)].append(product)

    deduped: list[Product] = []
    for group in groups.values():
        group.sort(key=lambda item: item.effective_price)
        kept: list[Product] = []
        for product in group:
            matched = None
            for candidate in kept:
                low = min(candidate.effective_price, product.effective_price)
                high = max(candidate.effective_price, product.effective_price)
                ratio = high / low if low > 0 else 99.0
                if (
                    jaccard(candidate.title, product.title) >= DEDUP_JACCARD
                    and DEDUP_RATIO_LOW <= ratio <= DEDUP_RATIO_HIGH
                ):
                    matched = candidate
                    break
            if matched is None:
                kept.append(product)
                continue
            reasons = []
            if matched.title != product.title:
                reasons.append("标题高度相似")
            reasons.append(f"价格比 {product.effective_price / matched.effective_price:.2f}")
            merged = matched
            _merge_into(merged, product)
            removed.append(
                _removed_entry(
                    product,
                    f"同店同款合并（{'，'.join(reasons)}，保留更低到手价）",
                    "duplicate",
                )
            )
            duplicate_removed += 1
        deduped.extend(kept)

    # 平台维度异常价剔除：低于中位价 12% 视为配件/引流款，高于 6 倍视为异常高价
    by_platform: dict[str, list[Product]] = defaultdict(list)
    for product in deduped:
        by_platform[product.platform].append(product)

    cleaned: list[Product] = []
    for platform, group in by_platform.items():
        platform_median = median([item.effective_price for item in group]) if group else 0.0
        for product in group:
            effective = product.effective_price
            if platform_median > 0 and effective < platform_median * LOW_OUTLIER_RATIO:
                product.flags.append("配件/引流款")
                removed.append(
                    _removed_entry(
                        product,
                        f"到手价仅为平台中位价的 {effective / platform_median * 100:.1f}%，判定为配件/引流款",
                        "outlier",
                    )
                )
                outlier_removed += 1
                continue
            if platform_median > 0 and effective > platform_median * HIGH_OUTLIER_RATIO:
                product.flags.append("异常高价")
                removed.append(
                    _removed_entry(
                        product,
                        f"到手价为平台中位价的 {effective / platform_median:.1f} 倍，判定为异常高价",
                        "outlier",
                    )
                )
                outlier_removed += 1
                continue
            cleaned.append(product)

    # 缺失评分以平台中位评分补全
    rated_by_platform: dict[str, list[float]] = defaultdict(list)
    for product in cleaned:
        if product.rating is not None:
            rated_by_platform[product.platform].append(product.rating)
    platform_rating_median = {
        platform: round(median(values), 2) for platform, values in rated_by_platform.items() if values
    }
    all_ratings = [value for values in rated_by_platform.values() for value in values]
    global_rating_median = round(median(all_ratings), 2) if all_ratings else 4.7
    for product in cleaned:
        if product.rating is None:
            product.rating = platform_rating_median.get(product.platform, global_rating_median)
            if "评分缺失已填充" not in product.flags:
                product.flags.append("评分缺失已填充")

    cleaned.sort(key=lambda item: (item.effective_price, item.platform, item.title))

    stats = {
        "invalid_removed": invalid_removed,
        "duplicate_removed": duplicate_removed,
        "outlier_removed": outlier_removed,
        "removed_count": len(removed),
    }
    return cleaned, removed, stats
