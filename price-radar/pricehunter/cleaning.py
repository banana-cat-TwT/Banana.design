# SPDX-License-Identifier: MIT
# SPDX-FileCopyrightText: 2026 巴拿拿猫 (BananaCat) · Banana.design
"""数据清洗：标准化、同店去重合并、异常价格剔除、缺失评分回填。"""

from __future__ import annotations

from collections import defaultdict

from .models import PLATFORMS, Product, RemovedItem
from .normalize import clean_title, jaccard, title_tokens

# 低于平台中位价 12% 基本是配件/引流款；高于 6 倍多为套装或异常数据
LOW_RATIO = 0.12
HIGH_RATIO = 6.0
DUP_SIMILARITY = 0.82
DUP_PRICE_RANGE = (0.6, 1.6)


def _median(values: list[float]) -> float:
    if not values:
        return 0.0
    ordered = sorted(values)
    mid = len(ordered) // 2
    if len(ordered) % 2:
        return ordered[mid]
    return (ordered[mid - 1] + ordered[mid]) / 2


def _merge(rep: Product, other: Product) -> None:
    """把同店重复铺货合并到更便宜的代表商品上。"""
    rep.sales = max(rep.sales, other.sales)
    if other.rating > rep.rating:
        rep.rating = other.rating
    if not rep.list_price and other.list_price:
        rep.list_price = other.list_price
    rep.dedup_merged += other.dedup_merged + 1


def clean_products(products: list[Product], keyword: str) -> tuple[list[Product], list[RemovedItem], dict]:
    removed: list[RemovedItem] = []
    valid: list[Product] = []

    for product in products:
        product.title = clean_title(product.title)
        product.shop = product.shop.strip() or PLATFORMS.get(product.platform, {}).get("name", "未知店铺")
        if product.price <= 0 or not product.title:
            removed.append(
                RemovedItem(product.platform, product.title or "(无标题)", product.price,
                            "价格或标题缺失，无法参与比价", "dropped")
            )
            continue
        valid.append(product)

    invalid_count = len(removed)

    # 1) 同平台 + 同店铺内，标题相似且价格区间接近的视为重复铺货
    groups: dict[tuple[str, str], list[Product]] = defaultdict(list)
    for product in valid:
        groups[(product.platform, product.shop)].append(product)

    deduped: list[Product] = []
    for group in groups.values():
        group.sort(key=lambda p: (p.effective_price, -p.sales))
        reps: list[tuple[Product, set[str]]] = []
        for item in group:
            tokens = title_tokens(item.title)
            matched: tuple[Product, set[str]] | None = None
            for rep, rep_tokens in reps:
                ratio = item.effective_price / rep.effective_price if rep.effective_price else 99
                if DUP_PRICE_RANGE[0] <= ratio <= DUP_PRICE_RANGE[1] and jaccard(tokens, rep_tokens) >= DUP_SIMILARITY:
                    matched = (rep, rep_tokens)
                    break
            if matched:
                rep = matched[0]
                _merge(rep, item)
                removed.append(
                    RemovedItem(item.platform, item.title, item.price,
                                f"同店重复铺货，已合并到该店最低价 ¥{rep.effective_price:.2f} 的同款商品",
                                "merged", rep.title)
                )
            else:
                reps.append((item, tokens))
        deduped.extend(rep for rep, _ in reps)

    # 2) 平台内价格带异常：低价配件 / 异常高价套装
    by_platform: dict[str, list[Product]] = defaultdict(list)
    for product in deduped:
        by_platform[product.platform].append(product)

    kept: list[Product] = []
    for platform, items in by_platform.items():
        median = _median([p.effective_price for p in items])
        for product in items:
            if median and product.effective_price < median * LOW_RATIO:
                removed.append(
                    RemovedItem(product.platform, product.title, product.price,
                                f"疑似配件/低价引流款（仅为平台中位价的 {product.effective_price / median * 100:.0f}%）",
                                "dropped")
                )
            elif median and product.effective_price > median * HIGH_RATIO:
                removed.append(
                    RemovedItem(product.platform, product.title, product.price,
                                f"疑似套装/异常高价（达到平台中位价的 {product.effective_price / median:.1f} 倍）",
                                "dropped")
                )
            else:
                kept.append(product)

    # 3) 缺失店铺评分按同平台中位数回填
    for platform, items in by_platform.items():
        ratings = [p.rating for p in items if p.rating > 0]
        fallback = round(_median(ratings), 1) if ratings else 4.6
        for product in items:
            if product.rating <= 0:
                product.rating = fallback
                product.flags.append("评分缺失已按平台中位数回填")

    for product in kept:
        if product.dedup_merged:
            product.flags.append(f"同店重复已合并 {product.dedup_merged} 条")
        product.badges = []

    kept.sort(key=lambda p: (p.effective_price, -p.sales))
    meta = {
        "invalid_removed": invalid_count,
        "duplicate_removed": sum(1 for r in removed if r.action == "merged"),
        "outlier_removed": sum(1 for r in removed if r.action == "dropped") - invalid_count,
    }
    return kept, removed, meta
