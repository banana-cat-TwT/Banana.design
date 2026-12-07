# SPDX-License-Identifier: MIT
# SPDX-FileCopyrightText: 2026 巴拿拿猫 (BananaCat) · Banana.design
"""分析层：横向对比、价格趋势、性价比评分与推荐。"""

from __future__ import annotations

import math
from datetime import date, timedelta

from .models import PLATFORMS, Product, RemovedItem, platform_name
from .normalize import human_price, human_sales

VERSION = "1.0.0"


def _median(values: list[float]) -> float:
    if not values:
        return 0.0
    ordered = sorted(values)
    mid = len(ordered) // 2
    return ordered[mid] if len(ordered) % 2 else (ordered[mid - 1] + ordered[mid]) / 2


def _mean(values: list[float]) -> float:
    return sum(values) / len(values) if values else 0.0


def _clamp(value: float, low: float = 0.0, high: float = 1.0) -> float:
    return max(low, min(high, value))


def _serialize(product: Product) -> dict:
    data = product.to_dict()
    data.pop("raw", None)
    return data


def _platform_series(items: list[Product], days: int) -> list[float]:
    """每个平台逐日最低到手价；缺历史的商品不参与。"""
    curves = [p.history[-days:] for p in items if len(p.history) >= days]
    if not curves:
        return []
    return [round(min(curve[i] for curve in curves), 2) for i in range(days)]


def analyze(
    keyword: str,
    platforms: list[str],
    products: list[Product],
    removed: list[RemovedItem],
    cleaning_meta: dict,
    raw_records: list[dict],
    elapsed_ms: int,
    source_name: str,
) -> dict:
    if not products:
        raise ValueError("清洗后没有可用商品，请更换关键词或检查采集源")

    prices = [p.effective_price for p in products]
    ratings = [p.rating for p in products]
    min_price, max_price = min(prices), max(prices)
    summary = {
        "raw_count": len(raw_records),
        "clean_count": len(products),
        "removed_count": len(removed),
        "duplicate_removed": cleaning_meta.get("duplicate_removed", 0),
        "outlier_removed": cleaning_meta.get("outlier_removed", 0),
        "invalid_removed": cleaning_meta.get("invalid_removed", 0),
        "min_price": round(min_price, 2),
        "max_price": round(max_price, 2),
        "median_price": round(_median(prices), 2),
        "mean_price": round(_mean(prices), 1),
        "price_spread_pct": round((max_price / min_price - 1) * 100, 1) if min_price else 0,
        "avg_rating": round(_mean(ratings), 2),
        "total_sales": sum(p.sales for p in products),
    }

    comparison = _compare(platforms, products)
    trend = _trend(products)
    _score(products)
    badges = _badges(products, max_price)
    recommendations = _recommendations(products)
    narrative = _narrative(summary, comparison, trend, keyword)

    return {
        "meta": {
            "keyword": keyword,
            "platforms": platforms,
            "platform_names": {code: platform_name(code) for code in platforms},
            "generated_at": products[0].collected_at,
            "elapsed_ms": elapsed_ms,
            "source": source_name,
            "version": VERSION,
            "days": 30,
        },
        "summary": summary,
        "products": [_serialize(p) for p in products],
        "raw_records": raw_records,
        "removed": [r.to_dict() for r in removed],
        "comparison": comparison,
        "trend": trend,
        "recommendations": recommendations,
        "badges": badges,
        "narrative": narrative,
    }


def _compare(platforms: list[str], products: list[Product]) -> dict:
    entries: list[dict] = []
    for code in platforms:
        items = [p for p in products if p.platform == code]
        if not items:
            continue
        lowest = min(items, key=lambda p: p.effective_price)
        entry = {
            "platform": code,
            "name": platform_name(code),
            "color": PLATFORMS.get(code, {}).get("color", "#888"),
            "count": len(items),
            "min_price": lowest.effective_price,
            "avg_price": round(_mean([p.effective_price for p in items]), 1),
            "median_price": round(_median([p.effective_price for p in items]), 1),
            "avg_rating": round(_mean([p.rating for p in items]), 2),
            "total_sales": sum(p.sales for p in items),
            "lowest": _serialize(lowest),
            "spark": _platform_series(items, 30),
        }
        entries.append(entry)

    entries.sort(key=lambda e: e["min_price"])
    cheapest = entries[0]
    priciest = entries[-1]
    gap = round(priciest["min_price"] - cheapest["min_price"], 2)
    gap_pct = round(gap / priciest["min_price"] * 100, 1) if priciest["min_price"] else 0.0
    return {
        "platforms": entries,
        "cheapest_platform": cheapest["platform"],
        "cheapest_platform_name": cheapest["name"],
        "cheapest_product": cheapest["lowest"],
        "priciest_platform": priciest["platform"],
        "price_gap": {"amount": gap, "pct": gap_pct},
        "cheapest_by_platform": {e["platform"]: e["lowest"]["effective_price"] for e in entries},
    }


def _trend(products: list[Product], days: int = 30) -> dict:
    platforms_present = [code for code in PLATFORMS if any(p.platform == code for p in products)]
    series: dict[str, list[float]] = {}
    for code in platforms_present:
        values = _platform_series([p for p in products if p.platform == code], days)
        if values:
            series[code] = values

    if not series:
        return {"available": False, "dates": [], "series": {}, "source": "empty"}

    export_series = dict(series)
    for index in range(days):
        export_series.setdefault("market", []).append(
            round(min(values[index] for values in series.values()), 2)
        )

    market = export_series["market"]
    latest = market[-1]
    changes = {
        "7d": round((latest / market[-8] - 1) * 100, 1) if len(market) >= 8 else 0.0,
        "30d": round((latest / market[0] - 1) * 100, 1) if len(market) > 1 else 0.0,
    }
    low_index = min(range(len(market)), key=market.__getitem__)
    high_index = max(range(len(market)), key=market.__getitem__)
    below = sum(1 for value in market[:-1] if value < latest)
    position = round(below / (len(market) - 1) * 100) if len(market) > 1 else 50

    start = date.today() - timedelta(days=len(market) - 1)
    dates = [(start + timedelta(days=i)).strftime("%m-%d") for i in range(len(market))]
    return {
        "available": True,
        "dates": dates,
        "series": export_series,
        "current": latest,
        "average": round(_mean(market), 1),
        "changes": changes,
        "lowest": {"date": dates[low_index], "price": market[low_index]},
        "highest": {"date": dates[high_index], "price": market[high_index]},
        "position_pct": position,
    }


def _score(products: list[Product]) -> None:
    prices = [p.effective_price for p in products]
    min_price, max_price = min(prices), max(prices)
    sales = [p.sales for p in products]
    max_sales = max(sales) or 1
    ratings = [p.rating for p in products]
    min_rating, max_rating = min(ratings), max(ratings)
    price_span = max_price - min_price
    rating_span = max_rating - min_rating

    for product in products:
        price_score = 1 - (product.effective_price - min_price) / price_span if price_span else 1.0
        sales_score = math.log1p(product.sales) / math.log1p(max_sales)
        rating_score = (product.rating - min_rating) / rating_span if rating_span else 0.7
        if product.history:
            ratio = product.effective_price / _mean(product.history)
            history_score = _clamp(1 - (ratio - 0.85) / 0.3)
        else:
            history_score = 0.5
        score = 100 * (
            0.38 * _clamp(price_score)
            + 0.24 * _clamp(sales_score)
            + 0.20 * _clamp(rating_score)
            + 0.18 * _clamp(history_score)
        )
        product.score = round(score, 1)


def _badges(products: list[Product], max_price: float) -> dict:
    ordered = sorted(products, key=lambda p: p.effective_price)
    cheapest = ordered[0]
    value = max(products, key=lambda p: p.score)
    hot = max(products, key=lambda p: p.sales)
    trusted = max(products, key=lambda p: (p.rating, p.sales))

    cheapest_by_platform: dict[str, Product] = {}
    for product in products:
        current = cheapest_by_platform.get(product.platform)
        if current is None or product.effective_price < current.effective_price:
            cheapest_by_platform[product.platform] = product

    history_low: list[Product] = []
    for product in products:
        if product.history and product.effective_price <= min(product.history) * 1.01:
            history_low.append(product)

    def add(product: Product, badge: str) -> None:
        if badge not in product.badges and len(product.badges) < 3:
            product.badges.append(badge)

    for product in products:
        if product is cheapest:
            add(product, "全场最低")
        elif cheapest_by_platform.get(product.platform) is product:
            add(product, "平台最低价")

    add(value, "性价比之选")
    add(hot, "销量爆款")
    add(trusted, "口碑之选")
    for product in sorted(history_low, key=lambda p: p.effective_price)[:2]:
        add(product, "历史低位")
    for product in products:
        if product.coupon >= 30 and product.discount_pct >= 20:
            add(product, "大额券")
        if product.rating >= 4.9:
            add(product, "高评分")

    # 让「性价比之选」排到标记第一位，表格里更醒目
    for product in products:
        if "性价比之选" in product.badges:
            product.badges.remove("性价比之选")
            product.badges.insert(0, "性价比之选")

    return {
        "cheapest": cheapest.to_dict()["product_id"],
        "value": value.to_dict()["product_id"],
        "hot": hot.to_dict()["product_id"],
        "trusted": trusted.to_dict()["product_id"],
    }


def _reasons(product: Product, products: list[Product], kind: str) -> list[str]:
    mean_price = _mean([p.effective_price for p in products])
    gap = (1 - product.effective_price / mean_price) * 100 if mean_price else 0
    history_mean = _mean(product.history) if product.history else product.effective_price
    vs_history = (1 - product.effective_price / history_mean) * 100 if history_mean else 0
    rank = sorted(products, key=lambda p: p.sales, reverse=True).index(product) + 1
    reasons: list[str] = []

    if kind == "value":
        reasons.append(f"到手价 {human_price(product.effective_price)}，{'低于' if gap >= 0 else '高于'}样本均价 {abs(gap):.1f}%")
        reasons.append(f"综合评分 {product.score:.0f}/100（价格 38% · 销量 24% · 评分 20% · 历史价 18%）")
        reasons.append(f"月销 {human_sales(product.sales)}，店铺评分 {product.rating:.1f}")
    elif kind == "sales":
        reasons.append(f"月销 {human_sales(product.sales)}，销量排名第 {rank}/{len(products)}")
        reasons.append(f"到手价 {human_price(product.effective_price)}，店铺评分 {product.rating:.1f}")
        reasons.append("高销量侧面验证了商品与店铺的稳定性")
    elif kind == "rating":
        best = max(p.rating for p in products)
        if product.rating >= best:
            reasons.append(f"店铺评分 {product.rating:.1f}，为样本最高")
        else:
            reasons.append(f"店铺评分 {product.rating:.1f}，样本最高 {best:.1f}")
        reasons.append(f"月销 {human_sales(product.sales)}，到手价 {human_price(product.effective_price)}")
        reasons.append("适合更看重售后与店铺口碑的购买场景")
    else:
        if not product.history:
            reasons.append("当前数据源未提供历史价格，暂以实时到手价展示")
            reasons.append(f"到手价 {human_price(product.effective_price)}，月销 {human_sales(product.sales)}")
            reasons.append("接入历史价格数据后可启用 30 天分位与低价判断")
            return reasons
        if vs_history >= 0:
            reasons.append(f"当前到手价较 30 日均价低 {vs_history:.1f}%")
        else:
            reasons.append(f"当前到手价较 30 日均价高 {abs(vs_history):.1f}%，建议关注回落")
        lowest = min(product.history) if product.history else product.effective_price
        ratio = product.effective_price / lowest if lowest else 1
        reasons.append(f"30 天最低 {human_price(lowest)}，当前为最低价的 {ratio:.2f} 倍")
        reasons.append(f"到手价 {human_price(product.effective_price)}，月销 {human_sales(product.sales)}")
    return reasons


def _recommendations(products: list[Product]) -> list[dict]:
    ordered = sorted(products, key=lambda p: p.effective_price)
    picked: list[Product] = []

    def take(candidates: list[Product], key) -> Product:
        remaining = [p for p in candidates if p not in picked] or candidates
        choice = max(remaining, key=key)
        picked.append(choice)
        return choice

    value = take(products, key=lambda p: p.score)
    hot = take(products, key=lambda p: p.sales)
    trusted = take(products, key=lambda p: (p.rating, p.sales))
    history_pool = [p for p in products if p.history] or products
    history = take(
        history_pool,
        key=lambda p: (1 - p.effective_price / (_mean(p.history) or p.effective_price))
        - (p.effective_price / max(p.effective_price for p in ordered)) * 0.1,
    )

    if not history.history:
        history_label = "价格参考"
    else:
        history_lowest = min(history.history)
        history_label = "历史低价" if history.effective_price <= history_lowest * 1.02 else "近期低点"

    result = []
    for kind, label, product in [
        ("value", "性价比之选", value),
        ("sales", "销量爆款", hot),
        ("rating", "口碑之选", trusted),
        ("history", history_label, history),
    ]:
        result.append(
            {
                "type": kind,
                "label": label,
                "score": product.score,
                "reasons": _reasons(product, products, kind),
                "product": _serialize(product),
            }
        )
    return result


def _narrative(summary: dict, comparison: dict, trend: dict, keyword: str) -> str:
    cheapest = comparison["cheapest_platform_name"]
    gap = comparison["price_gap"]
    text = (
        f"围绕「{keyword}」共采集 {summary['raw_count']} 件商品，清洗去重后保留 {summary['clean_count']} 件。"
        f"{cheapest}的最低价为 {human_price(comparison['cheapest_product']['effective_price'])}，"
        f"较最高平台低 {gap['pct']:.1f}%（{human_price(gap['amount'])}）。"
    )
    if trend.get("available"):
        position = trend["position_pct"]
        if position <= 30:
            advice = "当前市场最低价处于近 30 天低位，适合入手"
        elif position <= 70:
            advice = "当前价格处于近 30 天中位，可按需购买"
        else:
            advice = "当前价格处于近 30 天高位，建议观望或设置降价提醒"
        text += f"市场最低价当前为 {human_price(trend['current'])}，处于 30 天 {position}% 分位，{advice}。"
    return text
