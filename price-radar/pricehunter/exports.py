# SPDX-License-Identifier: MIT
# SPDX-FileCopyrightText: 2026 巴拿拿猫 (BananaCat) · Banana.design
"""导出：JSON / CSV(utf-8-sig) / Markdown。"""

from __future__ import annotations

import csv
import json
import os
from typing import Any

from .models import BANANA_DESIGN_BUILD_SIGNATURE
from .normalize import human_price, human_sales

CSV_COLUMNS = [
    "platform",
    "platform_name",
    "title",
    "price",
    "list_price",
    "coupon",
    "effective_price",
    "sales",
    "rating",
    "shop",
    "product_id",
    "url",
    "badges",
    "score",
    "flags",
    "dedup_merged",
    "collected_at",
]


def _ensure_parent(path: str) -> None:
    parent = os.path.dirname(os.path.abspath(path))
    if parent:
        os.makedirs(parent, exist_ok=True)


def export_json(result: dict[str, Any], path: str) -> str:
    _ensure_parent(path)
    with open(path, "w", encoding="utf-8") as handle:
        json.dump(result, handle, ensure_ascii=False, indent=2)
        handle.write("\n")
    return path


def export_csv(result: dict[str, Any], path: str) -> str:
    _ensure_parent(path)
    with open(path, "w", encoding="utf-8-sig", newline="") as handle:
        writer = csv.DictWriter(handle, fieldnames=CSV_COLUMNS, extrasaction="ignore")
        writer.writeheader()
        for product in result["products"]:
            row = dict(product)
            row["badges"] = "|".join(product.get("badges") or [])
            row["flags"] = "|".join(product.get("flags") or [])
            writer.writerow(row)
    return path


def export_markdown(result: dict[str, Any], path: str) -> str:
    _ensure_parent(path)
    meta = result["meta"]
    summary = result["summary"]
    lines: list[str] = []
    lines.append(f"# PriceRadar 比价报告 · {meta['keyword']}")
    lines.append("")
    lines.append(
        f"> 平台：{' / '.join(meta['platform_names'])} · 数据源：`{meta['source']}` · "
        f"生成时间：{meta['generated_at']} · 版本：v{meta['version']}"
    )
    lines.append("")
    lines.append("## 摘要")
    lines.append("")
    lines.append("| 指标 | 数值 |")
    lines.append("| --- | --- |")
    rows = [
        ("原始 / 清洗后", f"{summary['raw_count']} / {summary['clean_count']}"),
        ("移除数量", str(summary["removed_count"])),
        ("同款合并 / 异常 / 无效", f"{summary['duplicate_removed']} / {summary['outlier_removed']} / {summary['invalid_removed']}"),
        ("到手价区间", f"{human_price(summary['min_price'])} ~ {human_price(summary['max_price'])}"),
        ("中位价 / 均价", f"{human_price(summary['median_price'])} / {human_price(summary['mean_price'])}"),
        ("价差", f"{summary['price_spread_pct']:.1f}%"),
        ("平均评分", f"{summary['avg_rating']:.2f}" if summary["avg_rating"] else "-"),
        ("总销量", human_sales(summary["total_sales"])),
    ]
    for key, value in rows:
        lines.append(f"| {key} | {value} |")
    lines.append("")
    lines.append("## 平台对比")
    lines.append("")
    lines.append("| 平台 | 商品数 | 最低价 | 均价 | 中位价 | 平均评分 | 总销量 |")
    lines.append("| --- | ---: | ---: | ---: | ---: | ---: | ---: |")
    for block in result["comparison"]["platforms"]:
        rating = f"{block['avg_rating']:.2f}" if block["avg_rating"] else "-"
        lines.append(
            f"| {block['name']} | {block['count']} | {human_price(block['min_price'])} | "
            f"{human_price(block['avg_price'])} | {human_price(block['median_price'])} | "
            f"{rating} | {human_sales(block['total_sales'])} |"
        )
    gap = result["comparison"]["price_gap"]
    lines.append("")
    lines.append(
        f"最低平台：**{result['comparison']['cheapest_platform_name']}**，"
        f"平台中位价差 {human_price(gap['amount'])}（{gap['pct']:.1f}%）。"
    )
    lines.append("")
    lines.append("## 商品排行（到手价升序）")
    lines.append("")
    lines.append("| # | 平台 | 商品 | 到手价 | 优惠 | 销量 | 评分 | 评分值 | 标签 |")
    lines.append("| ---: | --- | --- | ---: | ---: | ---: | ---: | ---: | --- |")
    for index, product in enumerate(result["products"], start=1):
        rating = f"{product['rating']:.2f}" if product["rating"] is not None else "-"
        tags = " / ".join(product["badges"]) or "-"
        lines.append(
            f"| {index} | {product['platform_name']} | {product['title']} | "
            f"{human_price(product['effective_price'])} | {human_price(product['coupon'])} | "
            f"{human_sales(product['sales'])} | {rating} | {product['score']:.1f} | {tags} |"
        )
    lines.append("")
    lines.append("## 30 日趋势")
    lines.append("")
    trend = result["trend"]
    if trend["available"] and trend["current"] is not None:
        lines.append(
            f"- 当前市场最低价：{human_price(trend['current'])}"
            f"（30 日均价 {human_price(trend['average'])}）"
        )
        lines.append(
            f"- 7 日变化：{trend['changes']['7d']:+.1f}% · 30 日变化：{trend['changes']['30d']:+.1f}%"
        )
        lines.append(
            f"- 区间：{human_price(trend['lowest'])} ~ {human_price(trend['highest'])} · "
            f"当前分位：{trend['position_pct']:.1f}%"
        )
    else:
        lines.append("- 当前数据源未提供历史行情。")
    lines.append("")
    lines.append("## 推荐")
    lines.append("")
    for rec in result["recommendations"]:
        lines.append(f"### {rec['label']} · {rec['product']['title']}")
        lines.append(
            f"- 到手价 {human_price(rec['product']['effective_price'])} · "
            f"{rec['product']['platform_name']} · 综合评分 {rec['score']:.1f}"
        )
        for reason in rec["reasons"]:
            lines.append(f"- {reason}")
        lines.append("")
    lines.append("## 清洗记录")
    lines.append("")
    lines.append(
        f"同款合并 {summary['duplicate_removed']} 条、异常剔除 {summary['outlier_removed']} 条、"
        f"无效 {summary['invalid_removed']} 条。"
    )
    lines.append("")
    for item in result["removed"]:
        lines.append(
            f"- [{item['platform_name']}] {item['title']} · "
            f"{human_price(item['effective_price'])} · {item['reason']}"
        )
    lines.append("")
    lines.append("---")
    lines.append(
        f"PriceRadar v{result['meta']['version']} · © 2026 巴拿拿猫 (BananaCat) · Banana.design · "
        f"MIT License · build `{BANANA_DESIGN_BUILD_SIGNATURE}`"
    )
    lines.append("")
    with open(path, "w", encoding="utf-8") as handle:
        handle.write("\n".join(lines))
    return path
