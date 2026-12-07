# SPDX-License-Identifier: MIT
# SPDX-FileCopyrightText: 2026 巴拿拿猫 (BananaCat) · Banana.design
"""编排层：采集 → 清洗 → 分析，并以事件流形式暴露进度。"""

from __future__ import annotations

import time
from typing import Callable

from .analysis import analyze
from .cleaning import clean_products
from .models import PLATFORMS, Product
from .normalize import normalize_text
from .sources.base import BaseSource, SourceError
from .sources.gateway import AuthorizedApiSource
from .sources.html_file import HtmlSnapshotSource
from .sources.mock import MockSource

ProgressCallback = Callable[[dict], None]


class CollectionError(RuntimeError):
    pass


def build_source(name: str = "auto", html_path: str | None = None, delay: float = 0.0) -> BaseSource:
    if name == "mock":
        return MockSource(delay=delay)
    if name == "live":
        return AuthorizedApiSource()
    if name == "html":
        if not html_path:
            raise CollectionError("--source html 需要同时指定 --html-file <快照路径>")
        return HtmlSnapshotSource(html_path)
    if name == "auto":
        return AuthorizedApiSource() if AuthorizedApiSource.configured_platforms() else MockSource(delay=delay)
    raise CollectionError(f"未知数据源: {name}")


def _raw_record(product: Product) -> dict:
    return {
        "platform": product.platform,
        "platform_name": PLATFORMS.get(product.platform, {}).get("name", product.platform),
        "title": product.title,
        "price": product.price,
        "list_price": product.list_price,
        "coupon": product.coupon,
        "sales": product.sales,
        "rating": product.rating,
        "shop": product.shop,
        "url": product.url,
        "raw": product.raw,
    }


def run(
    keyword: str,
    platforms: list[str] | None = None,
    limit: int = 9,
    source: BaseSource | None = None,
    source_name: str = "mock",
    on_event: ProgressCallback | None = None,
) -> dict:
    started = time.perf_counter()
    emit = on_event or (lambda event: None)

    keyword = normalize_text(keyword)
    if not 1 <= len(keyword) <= 40:
        raise CollectionError("关键词长度需在 1-40 个字符之间")

    platforms = platforms or list(PLATFORMS)
    unknown = [p for p in platforms if p not in PLATFORMS]
    if unknown:
        raise CollectionError(f"不支持的平台: {', '.join(unknown)}")
    if not platforms:
        raise CollectionError("至少选择一个平台")

    source = source or MockSource()
    emit({"type": "stage", "stage": "init", "status": "done",
          "message": f"关键词「{keyword}」· {len(platforms)} 个平台", "elapsed_ms": 0})

    raw_products: list[Product] = []
    errors: list[dict] = []
    for code in platforms:
        name = PLATFORMS[code]["name"]
        emit({"type": "stage", "stage": f"fetch:{code}", "status": "running",
              "platform": code, "message": f"打开{name}搜索页，采集商品列表"})
        try:
            items = source.fetch(keyword, code, limit=limit)
        except (SourceError, ValueError) as exc:
            errors.append({"platform": code, "name": name, "message": str(exc)})
            emit({"type": "stage", "stage": f"fetch:{code}", "status": "error",
                  "platform": code, "message": f"{name}采集失败：{exc}"})
            continue
        raw_products.extend(items)
        emit({"type": "stage", "stage": f"fetch:{code}", "status": "done",
              "platform": code, "count": len(items),
              "message": f"{name}返回 {len(items)} 条商品"})

    if not raw_products:
        detail = "；".join(error["message"] for error in errors) or "无返回数据"
        raise CollectionError(f"所有平台均未采集到数据：{detail}")

    emit({"type": "stage", "stage": "clean", "status": "running",
          "message": "标准化标题、合并同店重复、剔除异常价格"})
    clean_started = time.perf_counter()
    cleaned, removed, meta = clean_products(raw_products, keyword)
    if not cleaned:
        raise CollectionError("清洗后没有可用商品，请更换关键词或检查采集源")
    emit({"type": "stage", "stage": "clean", "status": "done",
          "message": f"清洗完成：{len(raw_products)} → {len(cleaned)} 条"
                     f"（重复合并 {meta['duplicate_removed']} · 异常剔除 {meta['outlier_removed']}）",
          "elapsed_ms": int((time.perf_counter() - clean_started) * 1000)})

    emit({"type": "stage", "stage": "analyze", "status": "running",
          "message": "计算平台对比、30 天趋势与性价比评分"})
    raw_records = [_raw_record(p) for p in raw_products]
    now = time.strftime("%Y-%m-%d %H:%M:%S")
    for product in cleaned:
        if not product.collected_at:
            product.collected_at = now
    result = analyze(
        keyword=keyword,
        platforms=platforms,
        products=cleaned,
        removed=removed,
        cleaning_meta=meta,
        raw_records=raw_records,
        elapsed_ms=int((time.perf_counter() - started) * 1000),
        source_name=source.name if source.name else source_name,
    )
    result["meta"]["errors"] = errors
    result["meta"]["elapsed_ms"] = int((time.perf_counter() - started) * 1000)

    emit({"type": "stage", "stage": "analyze", "status": "done",
          "message": "分析完成，已生成对比、趋势与推荐", "elapsed_ms": result["meta"]["elapsed_ms"]})
    emit({"type": "result", "data": result})
    return result
