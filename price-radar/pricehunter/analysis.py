# SPDX-License-Identifier: MIT
# SPDX-FileCopyrightText: 2026 巴拿拿猫 (BananaCat) · Banana.design
"""分析：统计、评分、徽章、平台对比、30 日趋势与推荐。"""

from __future__ import annotations

from datetime import date, datetime, timedelta
from math import log1p
from statistics import mean, median
from typing import Any

from .models import PLATFORM_ORDER, PLATFORMS, Product, VERSION, platform_name
from .normalize import human_price, human_sales


def _position_pct(values: list[float], current: float | None) -> float:
    """分位：0 表示区间最低，100 表示最高。"""
    if current is None:
        return 0.0
    valid = [v for v in values if v is not None]
    if len(valid) < 2:
        return 0.0
    less = sum(1 for value in valid if value < current)
    return round(less / (len(valid) - 1) * 100, 1)


def _score_products(products: list[Product]) -> None:
    if not products:
        return
    prices = [p.effective_price for p in products]
    min_price, max_price = min(prices), max(prices)
    spread = max_price - min_price
    log_sales = [log1p(p.sales) for p in products]
    min_log, max_log = min(log_sales), max(log_sales)

    for product in products:
        if spread > 0:
            price_score = (max_price - product.effective_price) / spread
        else:
            price_score = 1.0
        if max_log > min_log:
            sales_score = (log1p(product.sales) - min_log) / (max_log - min_log)
        else:
            sales_score = 0.5
        rating = product.rating if product.rating is not None else 4.5
        rating_score = min(max((rating - 4.0) / 1.0, 0.0), 1.0)
        if len(product.history) >= 2:
            history_score = 1.0 - _position_pct(product.history, product.effective_price) / 100.0
        else:
            history_score = 0.5
        score = 100.0 * (
            0.38 * price_score + 0.24 * sales_score + 0.20 * rating_score + 0.18 * history_score
        )
        product.score = round(score, 1)


def _assign_badges(products: list[Product]) -> None:
    if not products:
        return
    global_min = min(p.effective_price for p in products)
    platform_min: dict[str, float] = {}
    for product in products:
        value = product.effective_price
        platform_min[product.platform] = min(platform_min.get(product.platform, value), value)

    sales_sorted = sorted((p.sales for p in products), reverse=True)
    top_sales_cut = sales_sorted[2] if len(sales_sorted) >= 3 else sales_sorted[-1]

    for product in products:
        badges: list[str] = []
        if product.effective_price == global_min:
            badges.append("全场最低")
        if product.effective_price == platform_min.get(product.platform):
            badges.append("平台最低价")
        if product.score >= 78:
            badges.append("性价比之选")
        if product.sales > 0 and product.sales >= top_sales_cut:
            badges.append("销量爆款")
        if product.rating is not None and product.rating >= 4.88:
            badges.append("口碑之选")
        if product.history and product.effective_price <= min(product.history) * 1.02:
            badges.append("历史低位")
        if product.coupon >= 100:
            badges.append("大额券")
        if product.rating is not None and product.rating >= 4.92:
            badges.append("高评分")
        product.badges = badges[:3]


def _daily_min_series(group: list[Product]) -> list[float]:
    histories = [p.history for p in group if p.history]
    if not histories:
        return []
    length = min(len(h) for h in histories)
    return [round(min(h[i] for h in histories), 2) for i in range(length)]


def _serialize(product: Product) -> dict[str, Any]:
    return product.to_dict()


def _build_comparison(products: list[Product]) -> dict[str, Any]:
    blocks: list[dict[str, Any]] = []
    for platform in PLATFORM_ORDER:
        group = [p for p in products if p.platform == platform]
        if not group:
            continue
        prices = [p.effective_price for p in group]
        ratings = [p.rating for p in group if p.rating is not None]
        lowest = min(group, key=lambda item: item.effective_price)
        blocks.append(
            {
                "platform": platform,
                "name": platform_name(platform),
                "color": PLATFORMS[platform]["color"],
                "count": len(group),
                "min_price": round(min(prices), 2),
                "avg_price": round(mean(prices), 2),
                "median_price": round(median(prices), 2),
                "avg_rating": round(mean(ratings), 2) if ratings else None,
                "total_sales": int(sum(p.sales for p in group)),
                "lowest": _serialize(lowest),
                "spark": _daily_min_series(group),
            }
        )

    cheapest_platform = None
    priciest_platform = None
    if blocks:
        cheapest = min(blocks, key=lambda b: b["median_price"])
        priciest = max(blocks, key=lambda b: b["median_price"])
        cheapest_platform = cheapest["platform"]
        priciest_platform = priciest["platform"]
        gap_amount = round(priciest["median_price"] - cheapest["median_price"], 2)
        gap_pct = round(gap_amount / cheapest["median_price"] * 100, 1) if cheapest["median_price"] > 0 else 0.0
    else:
        gap_amount, gap_pct = 0.0, 0.0

    cheapest_product = min(products, key=lambda item: item.effective_price) if products else None
    return {
        "platforms": blocks,
        "cheapest_platform": cheapest_platform,
        "cheapest_platform_name": platform_name(cheapest_platform) if cheapest_platform else "",
        "cheapest_product": _serialize(cheapest_product) if cheapest_product else None,
        "priciest_platform": priciest_platform,
        "price_gap": {"amount": gap_amount, "pct": gap_pct},
    }


def _build_trend(products: list[Product]) -> dict[str, Any]:
    platform_series: dict[str, list[float]] = {key: [] for key in PLATFORM_ORDER}
    for platform in PLATFORM_ORDER:
        group = [p for p in products if p.platform == platform]
        platform_series[platform] = _daily_min_series(group)

    lengths = [len(series) for series in platform_series.values() if series]
    if not lengths:
        return {
            "available": False,
            "dates": [],
            "series": {**platform_series, "market": []},
            "current": None,
            "average": None,
            "changes": {"7d": 0.0, "30d": 0.0},
            "lowest": None,
            "highest": None,
            "position_pct": 0.0,
        }

    length = max(lengths)
    market: list[float] = []
    for index in range(length):
        values = [
            series[index]
            for series in platform_series.values()
            if len(series) > index and series[index] is not None
        ]
        market.append(round(min(values), 2) if values else None)

    numeric_market = [value for value in market if value is not None]
    current = market[-1] if market else None
    average = round(mean(numeric_market), 2) if numeric_market else None
    change_7d = 0.0
    if current is not None and len(market) >= 8 and market[-8]:
        change_7d = round((current - market[-8]) / market[-8] * 100, 1)
    change_30d = 0.0
    if current is not None and numeric_market and numeric_market[0]:
        change_30d = round((current - numeric_market[0]) / numeric_market[0] * 100, 1)

    today = date.today()
    dates = [(today - timedelta(days=length - 1 - i)).isoformat() for i in range(length)]

    return {
        "available": True,
        "dates": dates,
        "series": {**platform_series, "market": market},
        "current": current,
        "average": average,
        "changes": {"7d": change_7d, "30d": change_30d},
        "lowest": min(numeric_market) if numeric_market else None,
        "highest": max(numeric_market) if numeric_market else None,
        "position_pct": _position_pct(market, current),
    }


def _recommendations(
    products: list[Product], median_price: float
) -> list[dict[str, Any]]:
    if not products:
        return []

    def price_reason(product: Product) -> str:
        diff = (product.effective_price - median_price) / median_price * 100 if median_price > 0 else 0.0
        word = "低于" if diff <= 0 else "高于"
        return f"到手价 {human_price(product.effective_price)}，{word}全站中位价 {abs(diff):.1f}%"

    def base_reason(product: Product) -> str:
        return (
            f"{product.platform_name} · 近30天销量 {human_sales(product.sales)} · "
            f"评分 {product.rating:.2f}"
        )

    value = max(products, key=lambda item: item.score)
    value_rec = {
        "type": "value",
        "label": "性价比之选",
        "score": value.score,
        "reasons": [
            f"综合评分 {value.score:.1f} 分，价格/销量/口碑/历史四维综合领先",
            price_reason(value),
            base_reason(value),
        ],
        "product": _serialize(value),
    }

    sales = max(products, key=lambda item: item.sales)
    if sales.sales > 0:
        sales_label = "销量爆款"
        sales_reasons = [
            f"近30天销量 {human_sales(sales.sales)}，位居本次采集第一",
            price_reason(sales),
            base_reason(sales),
        ]
    else:
        sales_label = "销量参考"
        sales_reasons = [
            "当前来源未提供销量数据，无法判断热销程度",
            price_reason(sales),
            base_reason(sales),
        ]
    sales_rec = {
        "type": "sales",
        "label": sales_label,
        "score": sales.score,
        "reasons": sales_reasons,
        "product": _serialize(sales),
    }

    rating = max(products, key=lambda item: item.rating if item.rating is not None else 0.0)
    rating_rec = {
        "type": "rating",
        "label": "口碑之选",
        "score": rating.score,
        "reasons": [
            f"评分 {rating.rating:.2f}，为本次采集最高",
            price_reason(rating),
            base_reason(rating),
        ],
        "product": _serialize(rating),
    }

    with_history = [p for p in products if len(p.history) >= 2]
    if with_history:
        history = min(
            with_history,
            key=lambda item: (item.effective_price / mean(item.history), item.effective_price),
        )
        lowest = min(history.history)
        average = mean(history.history)
        diff = (history.effective_price - average) / average * 100 if average > 0 else 0.0
        label = "历史低价" if history.effective_price <= lowest * 1.02 else "近期低点"
        history_rec = {
            "type": "history",
            "label": label,
            "score": history.score,
            "reasons": [
                f"现价 {human_price(history.effective_price)}，较 30 日均价 "
                f"{'低' if diff <= 0 else '高'} {abs(diff):.1f}%",
                f"30 日最低 {human_price(lowest)}，"
                f"{'当前处于历史低位' if history.effective_price <= lowest * 1.02 else '当前接近近期低点'}",
                base_reason(history),
            ],
            "product": _serialize(history),
        }
    else:
        reference = min(products, key=lambda item: item.effective_price)
        history_rec = {
            "type": "history",
            "label": "价格参考",
            "score": reference.score,
            "reasons": [
                "当前来源未提供 30 日历史行情，无法判断是否为历史低价",
                f"现价 {human_price(reference.effective_price)}，为本次采集最低价",
                "建议下单前复核实时页面价格与可用优惠券",
            ],
            "product": _serialize(reference),
        }

    return [value_rec, sales_rec, rating_rec, history_rec]


def _badge_summary(products: list[Product]) -> list[dict[str, Any]]:
    counts: dict[str, int] = {}
    for product in products:
        for badge in product.badges:
            counts[badge] = counts.get(badge, 0) + 1
    ordered = sorted(counts.items(), key=lambda item: (-item[1], item[0]))
    return [{"label": label, "count": count} for label, count in ordered]


def build_result(
    *,
    keyword: str,
    platforms: list[str],
    source: str,
    products: list[Product],
    raw_records: list[dict[str, Any]],
    removed: list[dict[str, Any]],
    stats: dict[str, int],
    elapsed_ms: float,
    errors: list[str] | None = None,
) -> dict[str, Any]:
    _score_products(products)
    _assign_badges(products)

    prices = [p.effective_price for p in products]
    ratings = [p.rating for p in products if p.rating is not None]
    min_price = round(min(prices), 2) if prices else 0.0
    max_price = round(max(prices), 2) if prices else 0.0
    median_price = round(median(prices), 2) if prices else 0.0
    mean_price = round(mean(prices), 2) if prices else 0.0
    price_spread_pct = round((max_price - min_price) / min_price * 100, 1) if min_price > 0 else 0.0

    summary = {
        "raw_count": len(raw_records),
        "clean_count": len(products),
        "removed_count": len(removed),
        "duplicate_removed": stats.get("duplicate_removed", 0),
        "outlier_removed": stats.get("outlier_removed", 0),
        "invalid_removed": stats.get("invalid_removed", 0),
        "min_price": min_price,
        "max_price": max_price,
        "median_price": median_price,
        "mean_price": mean_price,
        "price_spread_pct": price_spread_pct,
        "avg_rating": round(mean(ratings), 2) if ratings else None,
        "total_sales": int(sum(p.sales for p in products)),
    }

    comparison = _build_comparison(products)
    trend = _build_trend(products)
    recommendations = _recommendations(products, median_price)
    badges = _badge_summary(products)

    platform_desc = "仅覆盖单一平台。"
    if comparison["platforms"] and len(comparison["platforms"]) > 1:
        platform_desc = (
            f"{comparison['cheapest_platform_name']}中位价最低，"
            f"较最高平台价差约 {comparison['price_gap']['pct']:.1f}%。"
        )
    trend_desc = "30 日行情暂不可用。"
    if trend["available"] and trend["current"] is not None:
        trend_desc = (
            f"近 30 日市场最低价当前 {human_price(trend['current'])}，"
            f"处于 {trend['position_pct']:.1f}% 分位，"
            f"7 日 {trend['changes']['7d']:+.1f}%，30 日 {trend['changes']['30d']:+.1f}%。"
        )
    rec_desc = "暂无推荐。"
    if recommendations:
        top = recommendations[0]
        rec_desc = (
            f"综合推荐「{top['product']['title']}」"
            f"（{human_price(top['product']['effective_price'])}，{top['label']}）。"
        )

    narrative = (
        f"「{keyword}」共采集 {summary['raw_count']} 条，清洗后 {summary['clean_count']} 条"
        f"（同款合并 {summary['duplicate_removed']}、异常剔除 {summary['outlier_removed']}、"
        f"无效 {summary['invalid_removed']}）。到手价 {human_price(min_price)} – "
        f"{human_price(max_price)}，中位价 {human_price(median_price)}，"
        f"价差 {price_spread_pct:.1f}%。{platform_desc}{trend_desc}{rec_desc}"
    )

    return {
        "meta": {
            "keyword": keyword,
            "platforms": list(platforms),
            "platform_names": [platform_name(p) for p in platforms],
            "generated_at": datetime.now().astimezone().isoformat(timespec="seconds"),
            "elapsed_ms": round(elapsed_ms, 1),
            "source": source,
            "version": VERSION,
            "errors": list(errors or []),
        },
        "summary": summary,
        "products": [p.to_dict() for p in products],
        "raw_records": raw_records,
        "removed": removed,
        "comparison": comparison,
        "trend": trend,
        "recommendations": recommendations,
        "badges": badges,
        "narrative": narrative,
    }
