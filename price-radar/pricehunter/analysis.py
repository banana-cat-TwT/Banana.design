# SPDX-License-Identifier: MIT
# SPDX-FileCopyrightText: 2026 巴拿拿猫 (BananaCat) · Banana.design
"""平台对比、30 天趋势、综合评分、徽章与购买建议。"""

from __future__ import annotations

import math
import statistics
from datetime import date, datetime, timedelta
from typing import Any

from .models import PLATFORMS, Product, VERSION, platform_color, platform_name


def _dates() -> list[str]:
    today = date.today()
    return [(today - timedelta(days=29 - index)).isoformat() for index in range(30)]


def _clamp(value: float, low: float = 0.0, high: float = 1.0) -> float:
    return max(low, min(high, value))


def _brief(product: Product) -> dict[str, Any]:
    return {
        "product_id": product.product_id,
        "platform": product.platform,
        "platform_name": platform_name(product.platform),
        "title": product.title,
        "shop": product.shop,
        "price": round(float(product.price), 2),
        "effective_price": product.effective_price,
        "coupon": round(float(product.coupon), 2),
        "sales": int(product.sales),
        "rating": round(float(product.rating), 2),
        "url": product.url,
        "tags": list(product.tags),
        "score": round(float(product.score), 1),
        "badges": list(product.badges),
    }


def _assign_scores(products: list[Product]) -> None:
    if not products:
        return
    prices = [product.effective_price for product in products]
    min_price, max_price = min(prices), max(prices)
    max_sales = max(product.sales for product in products) or 1
    ratings = [product.rating for product in products]
    min_rating, max_rating = min(ratings), max(ratings)

    for product in products:
        if max_price > min_price:
            price_score = 1 - (product.effective_price - min_price) / (max_price - min_price)
        else:
            price_score = 1.0
        sales_score = math.log1p(max(product.sales, 0)) / math.log1p(max_sales)
        if max_rating > min_rating:
            rating_score = (product.rating - min_rating) / (max_rating - min_rating)
        else:
            rating_score = 1.0
        if len(product.history) >= 2:
            mean_history = statistics.fmean(product.history)
            diff = (mean_history - product.effective_price) / mean_history if mean_history else 0
            history_score = _clamp(0.5 + diff / 0.12 * 0.5)
        else:
            history_score = 0.5
        product.score = round(
            100
            * (
                0.38 * price_score
                + 0.24 * sales_score
                + 0.20 * rating_score
                + 0.18 * history_score
            ),
            1,
        )


def _assign_badges(products: list[Product]) -> dict[str, str]:
    if not products:
        return {"cheapest": "", "value": "", "hot": "", "trusted": ""}
    all_min = min(product.effective_price for product in products)
    platform_min: dict[str, float] = {}
    for product in products:
        current = platform_min.get(product.platform)
        if current is None or product.effective_price < current:
            platform_min[product.platform] = product.effective_price

    value_index = max(range(len(products)), key=lambda i: (products[i].score, products[i].sales))
    hot_index = max(range(len(products)), key=lambda i: products[i].sales)
    trusted_index = max(range(len(products)), key=lambda i: (products[i].rating, products[i].sales))
    rating_max = products[trusted_index].rating
    top_sales = set(
        sorted(range(len(products)), key=lambda i: products[i].sales, reverse=True)[:3]
    )

    for index, product in enumerate(products):
        badges: list[str] = []
        if index == value_index:
            badges.append("性价比之选")
        if product.effective_price == all_min:
            badges.append("全场最低")
        if product.effective_price == platform_min.get(product.platform):
            badges.append("平台最低价")
        if product.history and product.effective_price <= min(product.history) * 1.02:
            badges.append("历史低位")
        if index in top_sales:
            badges.append("销量爆款")
        if product.rating >= rating_max - 1e-9:
            badges.append("口碑之选")
        if product.coupon >= 100:
            badges.append("大额券")
        if product.rating >= 4.9:
            badges.append("高评分")
        product.badges = badges[:3]

    cheapest_index = min(range(len(products)), key=lambda i: products[i].effective_price)
    return {
        "cheapest": products[cheapest_index].product_id,
        "value": products[value_index].product_id,
        "hot": products[hot_index].product_id,
        "trusted": products[trusted_index].product_id,
    }


def _platform_series(products: list[Product], platform: str) -> list[float]:
    items = [p for p in products if p.platform == platform and len(p.history) >= 30]
    if not items:
        return []
    return [
        round(min(item.history[index] for item in items), 2)
        for index in range(30)
    ]


def _trend(products: list[Product], platforms: list[str]) -> dict[str, Any]:
    series: dict[str, list[float]] = {platform: _platform_series(products, platform) for platform in platforms}
    market: list[float] = []
    if any(series.get(platform) for platform in platforms):
        for index in range(30):
            values = [
                series[platform][index]
                for platform in platforms
                if series.get(platform) and index < len(series[platform])
            ]
            if values:
                market.append(round(min(values), 2))
    series["market"] = market

    for key in ("jd", "taobao", "pdd"):
        series.setdefault(key, [])

    dates = _dates() if market else []
    if not market:
        return {
            "available": False,
            "dates": [],
            "series": series,
            "current": 0,
            "average": 0,
            "changes": {"7d": 0, "30d": 0},
            "lowest": {"date": "", "price": 0},
            "highest": {"date": "", "price": 0},
            "position_pct": 0,
        }

    current = market[-1]
    average = round(statistics.fmean(market), 2)
    base_7d = market[-8] if len(market) >= 8 else market[0]
    changes = {
        "7d": round((current - base_7d) / base_7d * 100, 1) if base_7d else 0,
        "30d": round((current - market[0]) / market[0] * 100, 1) if market[0] else 0,
    }
    low_index = min(range(len(market)), key=lambda i: market[i])
    high_index = max(range(len(market)), key=lambda i: market[i])
    below = sum(1 for value in market if value < current)
    position_pct = round(below / len(market) * 100, 1)

    return {
        "available": True,
        "dates": dates,
        "series": series,
        "current": current,
        "average": average,
        "changes": changes,
        "lowest": {"date": dates[low_index], "price": market[low_index]},
        "highest": {"date": dates[high_index], "price": market[high_index]},
        "position_pct": position_pct,
    }


def _recommendations(products: list[Product]) -> list[dict[str, Any]]:
    if not products:
        return []

    def _entry(kind: str, label: str, product: Product, reasons: list[str]) -> dict[str, Any]:
        return {
            "type": kind,
            "label": label,
            "score": round(float(product.score), 1),
            "reasons": reasons[:3],
            "product": _brief(product),
        }

    value = max(products, key=lambda p: (p.score, p.sales))
    hot = max(products, key=lambda p: p.sales)
    trusted = max(products, key=lambda p: (p.rating, p.sales))
    candidates = [p for p in products if len(p.history) >= 2]
    if candidates:
        history_pick = min(
            candidates, key=lambda p: p.effective_price / statistics.fmean(p.history)
        )
    else:
        history_pick = min(products, key=lambda p: p.effective_price)

    recommendations = [
        _entry(
            "value",
            "性价比之选",
            value,
            [
                f"综合得分 {value.score:.1f}，在 {len(products)} 款商品中排名第 1",
                f"到手价 ¥{value.effective_price:,.2f}，较原价 ¥{value.list_price:,.2f} 省 {value.discount_pct:.1f}%",
                f"月销 {value.sales:,} 件 · 评分 {value.rating:.1f} 分",
            ],
        ),
        _entry(
            "hot",
            "销量爆款",
            hot,
            [
                f"月销 {hot.sales:,} 件，为全场最高",
                f"到手价 ¥{hot.effective_price:,.2f}，来自{platform_name(hot.platform)} · {hot.shop}",
                f"评分 {hot.rating:.1f} 分，"
                + ("标签 " + "/".join(hot.tags) if hot.tags else "店铺口碑稳定"),
            ],
        ),
        _entry(
            "trusted",
            "口碑之选",
            trusted,
            [
                f"评分 {trusted.rating:.1f} 分，为全场最高",
                f"月销 {trusted.sales:,} 件 · 到手价 ¥{trusted.effective_price:,.2f}",
                f"{platform_name(trusted.platform)} · {trusted.shop}",
            ],
        ),
    ]

    if len(history_pick.history) >= 2:
        mean_history = statistics.fmean(history_pick.history)
        low_history = min(history_pick.history)
        ratio = history_pick.effective_price / mean_history if mean_history else 1
        label = "历史低价" if history_pick.effective_price <= low_history * 1.02 else "近期低点"
        below_mean = (1 - ratio) * 100
        gap_low = (history_pick.effective_price / low_history - 1) * 100 if low_history else 0
        below = sum(1 for value_item in history_pick.history if value_item < history_pick.effective_price)
        position = round(below / len(history_pick.history) * 100, 1)
        recommendations.append(
            _entry(
                "history",
                label,
                history_pick,
                [
                    f"当前价 ¥{history_pick.effective_price:,.2f}，较 30 日均价 ¥{mean_history:,.2f} 低 {below_mean:.1f}%",
                    f"距离 30 天最低价 ¥{low_history:,.2f} 仅 {gap_low:.1f}%",
                    f"位于近 30 天 {position:.0f}% 分位（0% 为最低）",
                ],
            )
        )
    else:
        platform_prices = [
            p.effective_price for p in products if p.platform == history_pick.platform
        ]
        platform_avg = statistics.fmean(platform_prices) if platform_prices else history_pick.effective_price
        recommendations.append(
            _entry(
                "history",
                "价格参考",
                history_pick,
                [
                    f"当前价 ¥{history_pick.effective_price:,.2f}，该来源未提供 30 天历史价格",
                    f"同平台（{platform_name(history_pick.platform)}）均价 ¥{platform_avg:,.2f}，"
                    f"共 {len(platform_prices)} 款商品",
                    f"同平台最低价 ¥{min(platform_prices):,.2f}，建议结合实时促销信息判断入手时机",
                ],
            )
        )

    return recommendations


def build_result(
    keyword: str,
    platforms: list[str],
    source_name: str,
    raw_records: list[dict[str, Any]],
    products: list[Product],
    removed: list[dict[str, Any]],
    stats: dict[str, int],
    elapsed_ms: int,
    errors: list[str] | None = None,
) -> dict[str, Any]:
    errors = errors or []
    _assign_scores(products)
    badges = _assign_badges(products)

    prices = [product.effective_price for product in products]
    min_price = round(min(prices), 2) if prices else 0
    max_price = round(max(prices), 2) if prices else 0
    median_price = round(statistics.median(prices), 2) if prices else 0
    mean_price = round(statistics.fmean(prices), 2) if prices else 0
    spread = round((max_price - min_price) / min_price * 100, 1) if min_price else 0
    ratings = [product.rating for product in products]
    summary = {
        "raw_count": int(stats.get("raw_count", len(raw_records))),
        "clean_count": len(products),
        "removed_count": len(removed),
        "duplicate_removed": int(stats.get("duplicate_removed", 0)),
        "outlier_removed": int(stats.get("outlier_removed", 0)),
        "invalid_removed": int(stats.get("invalid_removed", 0)),
        "min_price": min_price,
        "max_price": max_price,
        "median_price": median_price,
        "mean_price": mean_price,
        "price_spread_pct": spread,
        "avg_rating": round(statistics.fmean(ratings), 2) if ratings else 0,
        "total_sales": int(sum(product.sales for product in products)),
    }

    trend = _trend(products, platforms)

    comparison_platforms: list[dict[str, Any]] = []
    for platform in platforms:
        items = [product for product in products if product.platform == platform]
        if not items:
            continue
        platform_prices = [product.effective_price for product in items]
        lowest = min(items, key=lambda p: p.effective_price)
        comparison_platforms.append(
            {
                "platform": platform,
                "name": platform_name(platform),
                "color": platform_color(platform),
                "count": len(items),
                "min_price": round(min(platform_prices), 2),
                "avg_price": round(statistics.fmean(platform_prices), 2),
                "median_price": round(statistics.median(platform_prices), 2),
                "avg_rating": round(statistics.fmean([product.rating for product in items]), 2),
                "total_sales": int(sum(product.sales for product in items)),
                "lowest": _brief(lowest),
                "spark": trend["series"].get(platform, []),
            }
        )

    comparison_platforms.sort(key=lambda item: item["min_price"])
    cheapest_platform = comparison_platforms[0] if comparison_platforms else None
    priciest_platform = comparison_platforms[-1] if comparison_platforms else None
    cheapest_product = min(products, key=lambda p: p.effective_price) if products else None

    price_gap = {"amount": 0, "pct": 0}
    if cheapest_platform and priciest_platform and cheapest_platform["min_price"] > 0:
        amount = round(priciest_platform["min_price"] - cheapest_platform["min_price"], 2)
        price_gap = {
            "amount": amount,
            "pct": round(amount / cheapest_platform["min_price"] * 100, 1),
        }

    cheapest_by_platform = {
        item["platform"]: item["lowest"] for item in comparison_platforms
    }

    comparison = {
        "platforms": comparison_platforms,
        "cheapest_platform": cheapest_platform["platform"] if cheapest_platform else "",
        "cheapest_platform_name": cheapest_platform["name"] if cheapest_platform else "",
        "cheapest_product": _brief(cheapest_product) if cheapest_product else None,
        "priciest_platform": priciest_platform["platform"] if priciest_platform else "",
        "priciest_platform_name": priciest_platform["name"] if priciest_platform else "",
        "price_gap": price_gap,
        "cheapest_by_platform": cheapest_by_platform,
    }

    recommendations = _recommendations(products)

    if products and cheapest_platform and priciest_platform:
        narrative = (
            f"{keyword} 本次共采集 {summary['raw_count']} 条原始记录，"
            f"清洗后保留 {summary['clean_count']} 条"
            f"（合并同店重复 {summary['duplicate_removed']} 条、"
            f"剔除异常 {summary['outlier_removed']} 条）。"
            f"{cheapest_platform['name']} 最低到手价 ¥{cheapest_platform['min_price']:,.2f}，"
            f"比 {priciest_platform['name']} 的 ¥{priciest_platform['min_price']:,.2f} "
            f"低 ¥{price_gap['amount']:,.2f}（{price_gap['pct']:.1f}%）。"
        )
        if trend["available"]:
            position = trend["position_pct"]
            if position <= 20:
                advice = "当前市场最低价接近 30 天低点，适合入手。"
            elif position >= 80:
                advice = "当前市场最低价处于 30 天高位，建议观望。"
            else:
                advice = "当前市场最低价处于 30 天中段，可结合促销节点决策。"
            narrative += f"当前市场最低价处于近 30 天的 {position:.1f}% 分位（0% 为最低）。{advice}"
    else:
        narrative = f"{keyword} 暂未获得可分析的商品数据。"

    return {
        "meta": {
            "keyword": keyword,
            "platforms": list(platforms),
            "platform_names": {p: platform_name(p) for p in platforms},
            "generated_at": datetime.now().isoformat(timespec="seconds"),
            "elapsed_ms": int(elapsed_ms),
            "source": source_name,
            "version": VERSION,
            "errors": list(errors),
        },
        "summary": summary,
        "products": [product.to_dict() for product in products],
        "raw_records": raw_records,
        "removed": removed,
        "comparison": comparison,
        "trend": trend,
        "recommendations": recommendations,
        "badges": badges,
        "narrative": narrative,
    }
