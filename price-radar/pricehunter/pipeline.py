# SPDX-License-Identifier: MIT
# SPDX-FileCopyrightText: 2026 巴拿拿猫 (BananaCat) · Banana.design
"""采集 → 清洗 → 分析的统一流水线，支持阶段进度回调（CLI / SSE）。"""

from __future__ import annotations

import time
from typing import Any, Callable

from .analysis import build_result
from .cleaning import clean_records
from .models import platform_name
from .sources import SourceError, make_source

StageCallback = Callable[[dict[str, Any]], None]


class PipelineError(Exception):
    pass


def run_pipeline(
    keyword: str,
    platforms: list[str],
    limit: int = 9,
    source: str = "auto",
    html_file: str | None = None,
    delay: float = 0.0,
    on_stage: StageCallback | None = None,
) -> dict[str, Any]:
    keyword = (keyword or "").strip()
    if not keyword:
        raise PipelineError("关键词不能为空。")
    if not platforms:
        raise PipelineError("至少选择一个平台。")

    start = time.perf_counter()
    errors: list[str] = []
    raw_records: list[dict[str, Any]] = []

    def elapsed_ms() -> int:
        return int((time.perf_counter() - start) * 1000)

    def emit(stage: str, status: str, message: str, count: int = 0) -> None:
        if on_stage is not None:
            on_stage(
                {
                    "type": "stage",
                    "stage": stage,
                    "status": status,
                    "message": message,
                    "count": int(count),
                    "elapsed_ms": elapsed_ms(),
                }
            )

    emit("init", "running", "解析关键词与平台配置…")
    try:
        data_source = make_source(source, html_file=html_file, delay=delay, platforms=platforms)
    except SourceError as exc:
        emit("init", "error", str(exc))
        raise PipelineError(str(exc)) from exc
    emit("init", "done", f"数据源就绪：{data_source.label}")

    for platform in platforms:
        stage = f"fetch:{platform}"
        emit(stage, "running", f"正在采集 {platform_name(platform)}…")
        try:
            records = data_source.fetch_platform(keyword, platform, limit)
        except SourceError as exc:
            errors.append(str(exc))
            emit(stage, "error", str(exc))
            continue
        except Exception as exc:  # noqa: BLE001 - 单平台失败不应中断整体流程
            message = f"{platform_name(platform)} 采集异常：{exc}"
            errors.append(message)
            emit(stage, "error", message)
            continue
        raw_records.extend(records)
        emit(stage, "done", f"{platform_name(platform)} 获取 {len(records)} 条原始记录", len(records))

    if not raw_records:
        detail = "；".join(errors) if errors else "数据源未返回任何记录"
        raise PipelineError(f"未采集到任何数据：{detail}")

    emit("clean", "running", "清洗标题、去重并剔除异常价格…")
    products, removed, stats = clean_records(raw_records)
    emit(
        "clean",
        "done",
        f"清洗保留 {len(products)} 条，合并 {stats['duplicate_removed']} 条、"
        f"剔除 {stats['outlier_removed'] + stats['invalid_removed']} 条",
        len(products),
    )

    emit("analyze", "running", "计算平台对比、30 天趋势与购买建议…")
    result = build_result(
        keyword=keyword,
        platforms=platforms,
        source_name=data_source.name,
        raw_records=raw_records,
        products=products,
        removed=removed,
        stats=stats,
        elapsed_ms=elapsed_ms(),
        errors=errors,
    )
    emit("analyze", "done", "分析完成", len(result["products"]))
    return result
