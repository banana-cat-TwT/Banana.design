# SPDX-License-Identifier: MIT
# SPDX-FileCopyrightText: 2026 巴拿拿猫 (BananaCat) · Banana.design
"""采集流程编排：来源路由 → 归一化 → 清洗 → 分析。"""

from __future__ import annotations

import os
import time
from typing import Any, Callable

from .analysis import build_result
from .cleaning import clean_products
from .models import Product, platform_name
from .normalize import clean_title, parse_price, parse_rating, parse_sales
from .sources import HtmlFileSource, LiveSource, MockSource, SourceError

Progress = Callable[[str, str], None]

RAW_TEXT_FIELDS = (
    "title",
    "price_text",
    "list_price_text",
    "coupon_text",
    "sales_text",
    "rating_text",
    "shop",
    "url",
    "product_id",
    "tags",
    "source",
)


def _emit(progress: Progress | None, stage: str, message: str) -> None:
    if progress is not None:
        progress(stage, message)


def _to_product(record: dict[str, Any]) -> Product:
    price = parse_price(record.get("price_text"))
    if price is None:
        price = 0.0
    list_price = parse_price(record.get("list_price_text"))
    if list_price is None or list_price < price:
        list_price = price
    coupon = parse_price(record.get("coupon_text")) or 0.0
    if coupon < 0:
        coupon = 0.0
    sales = parse_sales(record.get("sales_text"))
    rating = parse_rating(record.get("rating_text"))
    title = clean_title(str(record.get("title") or ""))
    raw = {key: record.get(key) for key in RAW_TEXT_FIELDS if key in record}

    product = Product(
        platform=str(record.get("platform") or "jd"),
        title=title or str(record.get("title") or "").strip(),
        price=round(float(price), 2),
        list_price=round(float(list_price), 2),
        coupon=round(float(coupon), 2),
        sales=int(sales),
        rating=rating,
        shop=str(record.get("shop") or "未知店铺"),
        url=str(record.get("url") or ""),
        product_id=str(record.get("product_id") or ""),
        tags=[str(t) for t in (record.get("tags") or [])],
        collected_at=str(record.get("collected_at") or ""),
        raw=raw,
    )

    direct_history = record.get("history")
    if isinstance(direct_history, (list, tuple)) and direct_history:
        history = []
        for value in direct_history:
            number = parse_price(value)
            if number is not None:
                history.append(round(number, 2))
        product.history = history
    else:
        factor = record.get("history_factor")
        if isinstance(factor, (list, tuple)) and factor:
            effective = product.effective_price
            history = [round(effective * float(value), 2) for value in factor]
            if history:
                history[-1] = effective
            product.history = history
    return product


def _public_record(record: dict[str, Any]) -> dict[str, Any]:
    public: dict[str, Any] = {}
    for key, value in record.items():
        if key.startswith("_") or key == "history_factor":
            continue
        public[key] = value
    public.setdefault("platform_name", platform_name(str(public.get("platform") or "jd")))
    return public


def run_collect(
    keyword: str,
    platforms: list[str],
    limit: int = 9,
    source: str = "auto",
    html_file: str | None = None,
    progress: Progress | None = None,
) -> dict[str, Any]:
    """执行一次完整采集，返回分析结果 JSON。"""
    keyword = (keyword or "").strip()
    if not keyword:
        raise SourceError("关键词不能为空，请提供要采集的商品关键词。")
    if not platforms:
        raise SourceError("至少需要选择一个平台（京东/淘宝/拼多多）。")
    limit = max(1, int(limit))
    started = time.perf_counter()

    records: list[dict[str, Any]] = []
    errors: list[str] = []
    actual_source = source

    if source == "html":
        if not html_file:
            raise SourceError("html 来源需要 --html-file 指定本地快照文件。")
        records = HtmlFileSource(html_file).fetch(keyword, platforms, limit)
        actual_source = "html"
    elif source == "mock":
        records = MockSource().fetch(keyword, platforms, limit)
        actual_source = "mock"
    elif source == "live":
        records = LiveSource().fetch(keyword, platforms, limit)
        actual_source = "live"
    else:
        live_platforms = [
            p for p in platforms if os.environ.get(f"PRICEHUNTER_{p.upper()}_API", "").strip()
        ]
        mock_platforms = [p for p in platforms if p not in live_platforms]
        if live_platforms:
            records.extend(LiveSource().fetch(keyword, live_platforms, limit))
        if mock_platforms:
            records.extend(MockSource().fetch(keyword, mock_platforms, limit))
        actual_source = "live" if not mock_platforms else ("mixed" if live_platforms else "mock")

    _emit(progress, "fetch", f"采集 {len(records)} 条原始记录 · 来源 {actual_source}")

    products = [_to_product(record) for record in records]
    _emit(progress, "normalize", f"字段归一化完成 {len(products)} 条")

    cleaned, removed, stats = clean_products(products)
    _emit(
        progress,
        "clean",
        f"清洗完成：保留 {len(cleaned)} 条，移除 {len(removed)} 条"
        f"（同款合并 {stats['duplicate_removed']}、异常 {stats['outlier_removed']}）",
    )
    if not cleaned:
        raise SourceError("清洗后无有效商品，请更换关键词或检查数据源。")

    elapsed_ms = (time.perf_counter() - started) * 1000
    result = build_result(
        keyword=keyword,
        platforms=platforms,
        source=actual_source,
        products=cleaned,
        raw_records=[_public_record(record) for record in records],
        removed=removed,
        stats=stats,
        elapsed_ms=elapsed_ms,
        errors=errors,
    )
    _emit(progress, "analyze", "评分、平台对比与 30 日趋势分析完成")
    return result
