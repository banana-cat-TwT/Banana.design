# SPDX-License-Identifier: MIT
# SPDX-FileCopyrightText: 2026 巴拿拿猫 (BananaCat) · Banana.design
"""零依赖终端渲染：CJK 宽度对齐、ANSI 配色、表格、分布条与 sparkline。"""

from __future__ import annotations

import sys
import unicodedata
from typing import Any, TextIO

from .models import platform_name

_COLOR_ENABLED = True
_LIME = "38;5;154"
_GREEN = "32"
_RED = "31"
_AMBER = "33"
_PINK = "35"
_DIM = "2"
_BOLD = "1"
_PLATFORM_CODES = {"jd": "31", "taobao": "33", "pdd": "35"}
_SOURCE_LABELS = {"mock": "Mock 演示数据", "live": "授权 API 网关", "html": "HTML 快照"}


def set_color(enabled: bool) -> None:
    global _COLOR_ENABLED
    _COLOR_ENABLED = bool(enabled)


def _paint(code: str, text: str) -> str:
    if not _COLOR_ENABLED or not code:
        return text
    return f"\033[{code}m{text}\033[0m"


def dwidth(text: str) -> int:
    width = 0
    for char in str(text):
        if unicodedata.combining(char):
            continue
        width += 2 if unicodedata.east_asian_width(char) in ("W", "F") else 1
    return width


def _truncate(text: str, width: int) -> str:
    text = str(text)
    if width <= 0:
        return ""
    if dwidth(text) <= width:
        return text
    out = ""
    used = 0
    for char in text:
        char_width = 2 if unicodedata.east_asian_width(char) in ("W", "F") else 1
        if used + char_width > width - 1:
            break
        out += char
        used += char_width
    return out + "…"


def _pad(text: str, width: int, align: str = "left") -> str:
    text = _truncate(str(text), width)
    gap = max(width - dwidth(text), 0)
    return " " * gap + text if align == "right" else text + " " * gap


def _money(value: float | int | None) -> str:
    if value is None:
        return "—"
    return f"¥{float(value):,.2f}"


def _sales(value: int | float | None) -> str:
    if value is None:
        return "—"
    number = int(value)
    if number >= 10000:
        return f"{number / 10000:.1f}万+"
    return f"{number:,}"


def _percent(value: float | None, signed: bool = True) -> str:
    if value is None:
        return "—"
    return f"{value:+.1f}%" if signed else f"{value:.1f}%"


def _elapsed(ms: int | float) -> str:
    ms = int(ms)
    if ms < 1000:
        return f"{ms} ms"
    return f"{ms / 1000:.2f} s"


def _table(
    headers: list[str],
    rows: list[list[tuple[str, str]]],
    aligns: list[str] | None = None,
) -> list[str]:
    aligns = aligns or ["left"] * len(headers)
    widths = [dwidth(header) for header in headers]
    for row in rows:
        for index, (text, _) in enumerate(row):
            widths[index] = max(widths[index], dwidth(text))

    def make_line(cells: list[tuple[str, str]]) -> str:
        parts = []
        for index, (text, code) in enumerate(cells):
            padded = _pad(text, widths[index], aligns[index])
            parts.append(_paint(code, padded) if code else padded)
        return "  " + "  ".join(parts).rstrip()

    lines = [make_line([(header, _BOLD) for header in headers])]
    lines.append("  " + "  ".join(_paint(_DIM, "─" * width) for width in widths))
    for row in rows:
        lines.append(make_line(row))
    return lines


def _section(out: TextIO, title: str) -> None:
    print("", file=out)
    print(f"  {_paint(_LIME, '▍')} {_paint(_BOLD, title)}", file=out)


def format_stage(event: dict[str, Any]) -> str | None:
    """把流水线阶段事件格式化为 CLI 单行；running 阶段返回 None。"""
    status = event.get("status")
    if status == "running":
        return None
    stage = str(event.get("stage") or "")
    if stage == "init":
        label = "初始化"
    elif stage.startswith("fetch:"):
        label = f"采集 {platform_name(stage.split(':', 1)[1])}"
    elif stage == "clean":
        label = "清洗"
    elif stage == "analyze":
        label = "分析"
    else:
        label = stage or "流程"
    symbol = "✓" if status == "done" else "✗"
    code = _GREEN if status == "done" else _RED
    message = str(event.get("message") or "")
    elapsed = event.get("elapsed_ms", 0)
    return (
        f"  {_paint(code, symbol)} {label} · {message}"
        f"  {_paint(_DIM, f'({elapsed}ms)')}"
    )


def _sparkline(values: list[float]) -> str:
    blocks = "▁▂▃▄▅▆▇█"
    if not values:
        return ""
    low, high = min(values), max(values)
    if high == low:
        return blocks[3] * len(values)
    result = []
    for value in values:
        index = int((value - low) / (high - low) * (len(blocks) - 1))
        result.append(blocks[max(0, min(index, len(blocks) - 1))])
    return "".join(result)


def render_result(
    result: dict[str, Any],
    top: int = 12,
    color: bool = True,
    export_paths: dict[str, str] | None = None,
    out: TextIO | None = None,
    stages: list[str] | None = None,
) -> None:
    global _COLOR_ENABLED
    _COLOR_ENABLED = bool(color)
    out = out or sys.stdout

    meta = result.get("meta", {})
    summary = result.get("summary", {})
    comparison = result.get("comparison", {})
    trend = result.get("trend", {})
    products = result.get("products", [])
    removed = result.get("removed", [])
    recommendations = result.get("recommendations", [])

    keyword = str(meta.get("keyword") or "")
    platforms_text = " / ".join(meta.get("platform_names", {}).values()) or "—"
    source_label = _SOURCE_LABELS.get(str(meta.get("source")), str(meta.get("source") or "—"))

    # Banner
    inner = 58
    title = "◉ PriceRadar · 电商价格雷达"
    print("", file=out)
    print("  " + _paint(_LIME, "╭" + "─" * inner + "╮"), file=out)
    print(
        "  "
        + _paint(_LIME, "│")
        + " "
        + _paint(_BOLD + ";" + _LIME, _pad(title, inner - 2))
        + " "
        + _paint(_LIME, "│"),
        file=out,
    )
    print(
        "  "
        + _paint(_LIME, "│")
        + " "
        + _pad(f"关键词：{keyword}", inner - 2)
        + " "
        + _paint(_LIME, "│"),
        file=out,
    )
    print(
        "  "
        + _paint(_LIME, "│")
        + " "
        + _pad(f"平台：{platforms_text}", inner - 2)
        + " "
        + _paint(_LIME, "│"),
        file=out,
    )
    print(
        "  "
        + _paint(_LIME, "│")
        + " "
        + _paint(_DIM, _pad(f"数据源：{source_label} · 生成 {meta.get('generated_at', '')}", inner - 2))
        + " "
        + _paint(_LIME, "│"),
        file=out,
    )
    print("  " + _paint(_LIME, "╰" + "─" * inner + "╯"), file=out)

    if stages:
        _section(out, "运行阶段")
        for line in stages:
            print(line, file=out)

    # Summary
    _section(out, "采集摘要")
    print(
        f"  原始 {summary.get('raw_count', 0)} 条 → 保留 {summary.get('clean_count', 0)} 条  |  "
        f"移除 {summary.get('removed_count', 0)} 条 "
        f"（合并 {summary.get('duplicate_removed', 0)} / 剔除 "
        f"{summary.get('outlier_removed', 0) + summary.get('invalid_removed', 0)}）",
        file=out,
    )
    print(
        f"  最低到手价 {_paint(_LIME, _money(summary.get('min_price')))}  ·  "
        f"中位价 {_money(summary.get('median_price'))}  ·  "
        f"最高价 {_money(summary.get('max_price'))}  ·  "
        f"价差 {_percent(summary.get('price_spread_pct'), signed=False)}",
        file=out,
    )
    print(
        f"  平均评分 {summary.get('avg_rating', 0):.2f}  ·  "
        f"总月销 {_sales(summary.get('total_sales'))}  ·  "
        f"耗时 {_elapsed(meta.get('elapsed_ms', 0))}",
        file=out,
    )

    # Platform comparison
    _section(out, "平台对比")
    rows: list[list[tuple[str, str]]] = []
    for item in comparison.get("platforms", []):
        star = "★" if item.get("platform") == comparison.get("cheapest_platform") else " "
        rows.append(
            [
                (f"{star} {item.get('name', '')}", _PLATFORM_CODES.get(item.get("platform", ""), "")),
                (str(item.get("count", 0)), ""),
                (_money(item.get("min_price")), _LIME),
                (_money(item.get("avg_price")), ""),
                (_money(item.get("median_price")), ""),
                (f"{item.get('avg_rating', 0):.2f}", ""),
                (_sales(item.get("total_sales")), ""),
            ]
        )
    for line in _table(
        ["平台", "商品", "最低价", "均价", "中位价", "评分", "月销"],
        rows,
        ["left", "right", "right", "right", "right", "right", "right"],
    ):
        print(line, file=out)
    gap = comparison.get("price_gap", {})
    if comparison.get("cheapest_platform"):
        print(
            f"  最低 {_paint(_LIME, comparison.get('cheapest_platform_name', ''))} "
            f"比最高 {comparison.get('priciest_platform_name', '')} 低 "
            f"{_money(gap.get('amount'))}（{gap.get('pct', 0):.1f}%）",
            file=out,
        )

    # Ranking
    _section(out, f"价格排行榜 · 前 {min(top, len(products))} 名")
    rows = []
    for rank, product in enumerate(products[:top], start=1):
        badge = " / ".join(product.get("badges") or []) or "—"
        rows.append(
            [
                (f"{rank:>2}", _AMBER if rank <= 3 else ""),
                (product.get("platform_name", ""), _PLATFORM_CODES.get(product.get("platform", ""), "")),
                (_truncate(product.get("title", ""), 32), ""),
                (_money(product.get("effective_price")), _LIME),
                (f"-¥{product.get('coupon', 0):,.0f}" if product.get("coupon") else "—", ""),
                (_sales(product.get("sales")), ""),
                (f"{product.get('rating', 0):.1f}", ""),
                (_truncate(badge, 22), ""),
            ]
        )
    for line in _table(
        ["#", "平台", "商品", "到手价", "优惠券", "月销", "评分", "徽章"],
        rows,
        ["right", "left", "left", "right", "right", "right", "right", "left"],
    ):
        print(line, file=out)

    # Distribution
    _section(out, "价格分布 · 5 档")
    prices = [float(product.get("effective_price") or 0) for product in products]
    if prices:
        low, high = min(prices), max(prices)
        step = (high - low) / 5 if high > low else 0
        counts = [0] * 5
        for price in prices:
            index = min(int((price - low) / step), 4) if step else 0
            counts[index] += 1
        max_count = max(counts) or 1
        for index, count in enumerate(counts):
            lower = low + step * index
            upper = low + step * (index + 1) if step else high
            bar = _pad("█" * round(count / max_count * 26), 26)
            share = count / len(prices) * 100
            print(
                f"  {_pad(_money(lower) + '–' + _money(upper), 23)} "
                f"{_paint(_LIME, bar)}  {count:>2} 条 {share:4.1f}%",
                file=out,
            )
    else:
        print("  暂无可用价格。", file=out)

    # Trend
    _section(out, "30 天价格趋势")
    if trend.get("available"):
        market = trend.get("series", {}).get("market", [])
        changes = trend.get("changes", {})
        lowest = trend.get("lowest", {})
        highest = trend.get("highest", {})
        print("  " + _paint(_LIME, _sparkline(market)), file=out)
        print(
            f"  今日 {_money(trend.get('current'))}  ·  "
            f"7 日 {_percent(changes.get('7d'))}  ·  "
            f"30 日 {_percent(changes.get('30d'))}  ·  "
            f"分位 {trend.get('position_pct', 0):.1f}%（0% 最低）",
            file=out,
        )
        print(
            f"  区间 {_money(lowest.get('price'))}（{lowest.get('date', '')}） – "
            f"{_money(highest.get('price'))}（{highest.get('date', '')}）",
            file=out,
        )
        for platform in ("jd", "taobao", "pdd"):
            if platform not in meta.get("platforms", []):
                continue
            series = trend.get("series", {}).get(platform) or []
            if series:
                print(
                    f"  {_paint(_PLATFORM_CODES[platform], _pad(platform_name(platform), 6))} "
                    f"{_sparkline(series)}  {_money(series[-1])}",
                    file=out,
                )
    else:
        print("  当前来源未提供 30 天历史价格，趋势分析不可用。", file=out)

    # Recommendations
    _section(out, "选购建议")
    for index, item in enumerate(recommendations, start=1):
        product = item.get("product", {})
        platform = product.get("platform", "")
        print(
            f"  {_paint(_LIME, f'[{index}]')} {_paint(_BOLD, item.get('label', ''))}"
            f"  ·  得分 {item.get('score', 0):.1f}",
            file=out,
        )
        print(
            f"      {_truncate(product.get('title', ''), 46)}",
            file=out,
        )
        print(
            f"      {_paint(_LIME, _money(product.get('effective_price')))}  ·  "
            f"{_paint(_PLATFORM_CODES.get(platform, ''), platform_name(platform))}  ·  "
            f"{_truncate(product.get('shop', ''), 22)}",
            file=out,
        )
        for reason in item.get("reasons", []):
            print(f"      · {reason}", file=out)

    # Cleaning log
    _section(out, f"清洗日志 · {len(removed)} 条")
    if not removed:
        print("  无重复或异常记录。", file=out)
    else:
        for item in removed:
            action = "合并" if item.get("action") == "merged" else "剔除"
            code = _GREEN if action == "合并" else _RED
            print(
                f"  {_paint(code, f'[{action}]')} "
                f"{item.get('platform_name', '')} "
                f"{_truncate(item.get('title', ''), 26)}  →  "
                f"{_truncate(item.get('reason', ''), 52)}",
                file=out,
            )

    # Errors
    if meta.get("errors"):
        _section(out, "采集告警")
        for message in meta["errors"]:
            print(f"  {_paint(_AMBER, '!')} {message}", file=out)

    # Exports
    _section(out, "导出")
    if export_paths:
        labels = {"json": "JSON", "csv": "CSV ", "md": "MD  "}
        for key in ("json", "csv", "md"):
            if export_paths.get(key):
                print(f"  {labels[key]}  {export_paths[key]}", file=out)
    else:
        print(
            f"  {_paint(_DIM, '使用 --json / --csv / --md 指定导出路径。')}",
            file=out,
        )

    # Footer
    print("", file=out)
    print(
        "  "
        + _paint(
            _DIM,
            "© 2026 巴拿拿猫 (BananaCat) · Banana.design · MIT  |  "
            "仅用于学习与演示，真实采集请使用授权 API。",
        ),
        file=out,
    )
    print("", file=out)
