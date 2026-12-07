# SPDX-License-Identifier: MIT
# SPDX-FileCopyrightText: 2026 巴拿拿猫 (BananaCat) · Banana.design
"""导出 JSON / CSV / Markdown 报告。"""

from __future__ import annotations

import csv
import json
import sys
from pathlib import Path
from typing import Any

_SOURCE_LABELS = {"mock": "Mock 演示数据", "live": "授权 API 网关", "html": "HTML 快照"}


def _prepare(path: str | Path) -> Path:
    target = Path(path).expanduser()
    if target.parent and not target.parent.exists():
        target.parent.mkdir(parents=True, exist_ok=True)
    return target


def write_json(result: dict[str, Any], path: str | Path) -> str:
    target = _prepare(path)
    target.write_text(
        json.dumps(result, ensure_ascii=False, indent=2),
        encoding="utf-8",
    )
    return str(target.resolve())


def write_csv(result: dict[str, Any], path: str | Path) -> str:
    target = _prepare(path)
    headers = [
        "排名",
        "平台",
        "标题",
        "店铺",
        "到手价",
        "原价",
        "优惠券",
        "销量",
        "评分",
        "徽章",
        "标签",
        "链接",
        "得分",
    ]
    with target.open("w", encoding="utf-8-sig", newline="") as handle:
        writer = csv.writer(handle)
        writer.writerow(headers)
        for rank, product in enumerate(result.get("products", []), start=1):
            writer.writerow(
                [
                    rank,
                    product.get("platform_name", ""),
                    product.get("title", ""),
                    product.get("shop", ""),
                    f"{product.get('effective_price', 0):.2f}",
                    f"{product.get('list_price', 0):.2f}",
                    f"{product.get('coupon', 0):.2f}",
                    product.get("sales", 0),
                    f"{product.get('rating', 0):.2f}",
                    " / ".join(product.get("badges") or []),
                    " / ".join(product.get("tags") or []),
                    product.get("url", ""),
                    f"{product.get('score', 0):.1f}",
                ]
            )
    return str(target.resolve())


def _md(value: Any) -> str:
    return str(value).replace("|", "\\|").replace("\n", " ")


def _money(value: float | int | None) -> str:
    if value is None:
        return "—"
    return f"¥{float(value):,.2f}"


def _sales(value: int | float | None) -> str:
    number = int(value or 0)
    if number >= 10000:
        return f"{number / 10000:.1f}万+"
    return f"{number:,}"


def write_markdown(result: dict[str, Any], path: str | Path) -> str:
    target = _prepare(path)
    meta = result.get("meta", {})
    summary = result.get("summary", {})
    comparison = result.get("comparison", {})
    trend = result.get("trend", {})
    products = result.get("products", [])
    recommendations = result.get("recommendations", [])
    removed = result.get("removed", [])

    lines: list[str] = []
    lines.append("<!-- SPDX-License-Identifier: MIT -->")
    lines.append(
        "<!-- SPDX-FileCopyrightText: 2026 巴拿拿猫 (BananaCat) · Banana.design -->"
    )
    lines.append("")
    lines.append(f"# PriceRadar · {meta.get('keyword', '')} 价格报告")
    lines.append("")
    lines.append(
        f"> 生成于 {meta.get('generated_at', '')} · "
        f"数据源 {_SOURCE_LABELS.get(str(meta.get('source')), meta.get('source', ''))} · "
        f"耗时 {meta.get('elapsed_ms', 0)} ms"
    )
    lines.append("")
    lines.append("## 一、概览")
    lines.append("")
    lines.append(f"{result.get('narrative', '')}")
    lines.append("")
    lines.append("| 指标 | 数值 |")
    lines.append("| --- | --- |")
    overview = [
        ("原始记录", summary.get("raw_count", 0)),
        ("清洗后保留", summary.get("clean_count", 0)),
        ("合并重复", summary.get("duplicate_removed", 0)),
        ("剔除异常", summary.get("outlier_removed", 0) + summary.get("invalid_removed", 0)),
        ("最低到手价", _money(summary.get("min_price"))),
        ("中位价", _money(summary.get("median_price"))),
        ("最高到手价", _money(summary.get("max_price"))),
        ("价差", f"{summary.get('price_spread_pct', 0):.1f}%"),
        ("平均评分", f"{summary.get('avg_rating', 0):.2f}"),
        ("总月销", _sales(summary.get("total_sales"))),
    ]
    for label, value in overview:
        lines.append(f"| {label} | {_md(value)} |")
    lines.append("")

    lines.append("## 二、平台对比")
    lines.append("")
    lines.append("| 平台 | 商品数 | 最低价 | 均价 | 中位价 | 平均评分 | 总月销 |")
    lines.append("| --- | ---: | ---: | ---: | ---: | ---: | ---: |")
    for item in comparison.get("platforms", []):
        lines.append(
            f"| {_md(item.get('name', ''))} | {item.get('count', 0)} | "
            f"{_money(item.get('min_price'))} | {_money(item.get('avg_price'))} | "
            f"{_money(item.get('median_price'))} | {item.get('avg_rating', 0):.2f} | "
            f"{_sales(item.get('total_sales'))} |"
        )
    gap = comparison.get("price_gap", {})
    if comparison.get("cheapest_platform"):
        lines.append("")
        lines.append(
            f"**{comparison.get('cheapest_platform_name', '')}** 最低价比 "
            f"**{comparison.get('priciest_platform_name', '')}** 低 "
            f"{_money(gap.get('amount'))}（{gap.get('pct', 0):.1f}%）。"
        )
    lines.append("")

    lines.append("## 三、商品排行（全部）")
    lines.append("")
    lines.append("| 排名 | 平台 | 商品 | 到手价 | 原价 | 优惠券 | 月销 | 评分 | 徽章 |")
    lines.append("| ---: | --- | --- | ---: | ---: | ---: | ---: | ---: | --- |")
    for rank, product in enumerate(products, start=1):
        lines.append(
            f"| {rank} | {_md(product.get('platform_name', ''))} | "
            f"[{_md(product.get('title', ''))}]({product.get('url', '')}) | "
            f"{_money(product.get('effective_price'))} | {_money(product.get('list_price'))} | "
            f"{_money(product.get('coupon'))} | {_sales(product.get('sales'))} | "
            f"{product.get('rating', 0):.1f} | {_md(' / '.join(product.get('badges') or []) or '—')} |"
        )
    lines.append("")

    lines.append("## 四、选购建议")
    lines.append("")
    for index, item in enumerate(recommendations, start=1):
        product = item.get("product", {})
        lines.append(f"### {index}. {item.get('label', '')} · 得分 {item.get('score', 0):.1f}")
        lines.append("")
        lines.append(
            f"**[{_md(product.get('title', ''))}]({product.get('url', '')})**  "
            f"{_money(product.get('effective_price'))} · "
            f"{_md(product.get('platform_name', ''))} · {_md(product.get('shop', ''))}"
        )
        lines.append("")
        for reason in item.get("reasons", []):
            lines.append(f"- {reason}")
        lines.append("")

    lines.append("## 五、30 天趋势")
    lines.append("")
    if trend.get("available"):
        changes = trend.get("changes", {})
        lines.append(f"- 当前市场最低价：{_money(trend.get('current'))}")
        lines.append(f"- 30 日均价：{_money(trend.get('average'))}")
        lines.append(f"- 7 日变化：{changes.get('7d', 0):+.1f}%")
        lines.append(f"- 30 日变化：{changes.get('30d', 0):+.1f}%")
        lines.append(
            f"- 30 天最低：{_money(trend.get('lowest', {}).get('price'))}"
            f"（{trend.get('lowest', {}).get('date', '')}）"
        )
        lines.append(
            f"- 30 天最高：{_money(trend.get('highest', {}).get('price'))}"
            f"（{trend.get('highest', {}).get('date', '')}）"
        )
        lines.append(f"- 当前分位：{trend.get('position_pct', 0):.1f}%（0% 为最低）")
    else:
        lines.append("- 当前来源未提供 30 天历史价格，趋势分析不可用。")
    lines.append("")

    lines.append("## 六、清洗记录")
    lines.append("")
    if removed:
        lines.append("| 动作 | 平台 | 商品 | 原因 |")
        lines.append("| --- | --- | --- | --- |")
        for item in removed:
            action = "合并" if item.get("action") == "merged" else "剔除"
            lines.append(
                f"| {action} | {_md(item.get('platform_name', ''))} | "
                f"{_md(item.get('title', ''))} | {_md(item.get('reason', ''))} |"
            )
    else:
        lines.append("无重复或异常记录。")
    lines.append("")
    lines.append("---")
    lines.append("")
    lines.append(
        "© 2026 巴拿拿猫 (BananaCat) · Banana.design · MIT  |  "
        "仅用于学习与演示，真实采集请使用授权 API。"
    )
    lines.append("")

    target.write_text("\n".join(lines), encoding="utf-8")
    return str(target.resolve())


def write_exports(
    result: dict[str, Any],
    json_path: str | None = None,
    csv_path: str | None = None,
    md_path: str | None = None,
) -> dict[str, str]:
    paths: dict[str, str] = {}
    try:
        if json_path:
            paths["json"] = write_json(result, json_path)
        if csv_path:
            paths["csv"] = write_csv(result, csv_path)
        if md_path:
            paths["md"] = write_markdown(result, md_path)
    except OSError as exc:
        print(f"导出失败：{exc}", file=sys.stderr)
    return paths
