# SPDX-License-Identifier: MIT
# SPDX-FileCopyrightText: 2026 巴拿拿猫 (BananaCat) · Banana.design
"""终端渲染：ANSI 颜色、CJK 宽度感知表格、行情图与推荐区块。"""

from __future__ import annotations

import re
import unicodedata
from typing import Any, Sequence

from .models import BANANA_DESIGN_BUILD_SIGNATURE, PLATFORMS
from .normalize import human_price, human_sales

ANSI_RE = re.compile(r"\x1b\[[0-9;]*m")
SPARK_CHARS = "▁▂▃▄▅▆▇█"


class Style:
    def __init__(self, enabled: bool) -> None:
        self.enabled = enabled

    def paint(self, text: str, code: str) -> str:
        if not self.enabled or not code:
            return text
        return f"\x1b[{code}m{text}\x1b[0m"


def _char_width(char: str) -> int:
    if unicodedata.combining(char):
        return 0
    return 2 if unicodedata.east_asian_width(char) in ("W", "F") else 1


def dwidth(text: str) -> int:
    return sum(_char_width(ch) for ch in ANSI_RE.sub("", text))


def pad(text: str, width: int, align: str = "left") -> str:
    gap = width - dwidth(text)
    if gap <= 0:
        return text
    if align == "right":
        return " " * gap + text
    if align == "center":
        left = gap // 2
        return " " * left + text + " " * (gap - left)
    return text + " " * gap


def truncate(text: str, width: int) -> str:
    if dwidth(text) <= width:
        return text
    out: list[str] = []
    used = 0
    for char in text:
        char_width = _char_width(char)
        if used + char_width > max(1, width - 1):
            break
        out.append(char)
        used += char_width
    return "".join(out) + "…"


def _table(headers: Sequence[str], rows: Sequence[Sequence[str]], aligns: Sequence[str]) -> list[str]:
    widths = []
    for index, header in enumerate(headers):
        width = dwidth(header)
        for row in rows:
            if index < len(row):
                width = max(width, dwidth(row[index]))
        widths.append(width)
    header_line = "  ".join(pad(header, widths[i], aligns[i]) for i, header in enumerate(headers))
    separator = "  ".join("─" * widths[i] for i in range(len(headers)))
    lines = [header_line, separator]
    for row in rows:
        lines.append("  ".join(pad(row[i], widths[i], aligns[i]) for i in range(len(headers))))
    return lines


def _platform(style: Style, key: str, text: str | None = None) -> str:
    info = PLATFORMS.get(key, {"name": key, "ansi": ""})
    return style.paint(text or info["name"], info.get("ansi", ""))


def _sparkline(values: Sequence[float | None]) -> str:
    numeric = [float(v) for v in values if v is not None]
    if not numeric:
        return ""
    low, high = min(numeric), max(numeric)
    if high - low < 1e-9:
        return SPARK_CHARS[3] * len(numeric)
    chars = []
    for value in values:
        if value is None:
            chars.append(" ")
            continue
        ratio = (float(value) - low) / (high - low)
        index = round(ratio * (len(SPARK_CHARS) - 1))
        chars.append(SPARK_CHARS[max(0, min(len(SPARK_CHARS) - 1, index))])
    return "".join(chars)


def _banner(style: Style, meta: dict[str, Any]) -> list[str]:
    inner = 68
    title = "PriceRadar · 全网比价雷达"
    sub = "京东 · 淘宝 · 拼多多 | 30 日价格追踪"
    source_line = f"数据源: {meta['source']} · v{meta['version']}"
    return [
        "╔" + "═" * inner + "╗",
        "║" + pad("  " + style.paint(title, "1;36"), inner) + "║",
        "║" + pad("  " + sub, inner) + "║",
        "║" + pad("  " + style.paint(source_line, "90"), inner) + "║",
        "╚" + "═" * inner + "╝",
    ]


def _section(style: Style, title: str) -> str:
    width = max(0, 58 - dwidth(title))
    return style.paint(f"── {title} " + "─" * width, "90")


def _summary_rows(result: dict[str, Any]) -> list[list[str]]:
    meta, summary = result["meta"], result["summary"]
    rating = f"{summary['avg_rating']:.2f}" if summary["avg_rating"] else "-"
    return [
        ["关键词", meta["keyword"], "数据源", meta["source"]],
        ["平台", " / ".join(meta["platform_names"]), "耗时", f"{meta['elapsed_ms']:.0f} ms"],
        [
            "原始 → 清洗",
            f"{summary['raw_count']} → {summary['clean_count']}",
            "移除",
            str(summary["removed_count"]),
        ],
        [
            "到手价",
            f"{human_price(summary['min_price'])} ~ {human_price(summary['max_price'])}",
            "中位价",
            human_price(summary["median_price"]),
        ],
        ["价差", f"{summary['price_spread_pct']:.1f}%", "平均评分", rating],
        ["总销量", human_sales(summary["total_sales"]), "均价", human_price(summary["mean_price"])],
    ]


def _distribution(result: dict[str, Any], style: Style) -> list[str]:
    prices = sorted(product["effective_price"] for product in result["products"])
    if not prices:
        return ["  （无数据）"]
    low, high = prices[0], prices[-1]
    if high - low < 1e-9:
        return [f"  {human_price(low)}  {'█' * 28} {len(prices)}"]
    step = (high - low) / 5
    bins: list[list[float]] = [[] for _ in range(5)]
    for value in prices:
        index = min(4, int((value - low) / step)) if step > 0 else 0
        bins[index].append(value)
    max_count = max(len(bucket) for bucket in bins) or 1
    lines = []
    for index, bucket in enumerate(bins):
        start = low + step * index
        end = low + step * (index + 1)
        label = f"{human_price(start)} - {human_price(end)}"
        bar = "█" * round(len(bucket) / max_count * 26)
        lines.append(f"  {pad(label, 23)} {style.paint(bar, '36')} {len(bucket)}")
    return lines


def render_banner(meta: dict[str, Any], color: bool = True) -> str:
    return "\n".join(_banner(Style(color), meta))


def render_report(
    result: dict[str, Any], top: int = 12, color: bool = True, include_banner: bool = True
) -> str:
    style = Style(color)
    meta = result["meta"]
    summary = result["summary"]
    comparison = result["comparison"]
    trend = result["trend"]

    lines: list[str] = _banner(style, meta) if include_banner else []
    lines.append("")
    lines.append(_section(style, "数据概览"))
    lines.extend(
        _table(
            ["项目", "值", "项目", "值"],
            _summary_rows(result),
            ["left", "left", "left", "left"],
        )
    )
    if result["badges"]:
        badge_text = " · ".join(f"{item['label']}×{item['count']}" for item in result["badges"])
        lines.append("")
        lines.append("  " + style.paint("徽章  ", "90") + badge_text)

    lines.append("")
    lines.append(_section(style, "平台对比"))
    rows = []
    for block in comparison["platforms"]:
        rating = f"{block['avg_rating']:.2f}" if block["avg_rating"] else "-"
        rows.append(
            [
                _platform(style, block["platform"]),
                str(block["count"]),
                human_price(block["min_price"]),
                human_price(block["avg_price"]),
                human_price(block["median_price"]),
                rating,
                human_sales(block["total_sales"]),
            ]
        )
    if rows:
        lines.extend(
            _table(
                ["平台", "商品数", "最低价", "均价", "中位价", "均评分", "总销量"],
                rows,
                ["left", "right", "right", "right", "right", "right", "right"],
            )
        )
    lines.append("")
    for block in comparison["platforms"]:
        spark = _sparkline(block["spark"])
        if spark:
            lines.append("  " + pad(_platform(style, block["platform"]), 8) + " " + style.paint(spark, "36"))
    gap = comparison["price_gap"]
    if comparison["cheapest_platform"]:
        lines.append("")
        lines.append(
            "  "
            + style.paint("最低平台  ", "90")
            + _platform(style, comparison["cheapest_platform"])
            + f"  中位价差 {human_price(gap['amount'])}（{gap['pct']:.1f}%）"
        )

    lines.append("")
    lines.append(_section(style, f"价格排行 TOP {min(top, len(result['products']))}"))
    rank_rows = []
    for index, product in enumerate(result["products"][: max(1, top)], start=1):
        rating = f"{product['rating']:.2f}" if product["rating"] is not None else "-"
        badges = " / ".join(product["badges"]) or "-"
        price_display = human_price(product["effective_price"])
        if index == 1:
            price_display = style.paint(price_display, "1;32")
        rank_rows.append(
            [
                str(index),
                _platform(style, product["platform"]),
                truncate(product["title"], 24),
                price_display,
                human_price(product["coupon"]),
                human_sales(product["sales"]),
                rating,
                truncate(badges, 16),
            ]
        )
    if rank_rows:
        lines.extend(
            _table(
                ["#", "平台", "商品", "到手价", "优惠", "销量", "评分", "徽章"],
                rank_rows,
                ["right", "left", "left", "right", "right", "right", "right", "left"],
            )
        )

    lines.append("")
    lines.append(_section(style, "价格分布（5 档）"))
    lines.extend(_distribution(result, style))

    lines.append("")
    lines.append(_section(style, "30 日行情"))
    if trend["available"] and trend["current"] is not None:
        lines.append("  " + style.paint(_sparkline(trend["series"]["market"]), "36"))
        lines.append(
            "  "
            + f"当前 {human_price(trend['current'])} · 均价 {human_price(trend['average'])} · "
            + f"7日 {trend['changes']['7d']:+.1f}% · 30日 {trend['changes']['30d']:+.1f}% · "
            + f"分位 {trend['position_pct']:.1f}%"
        )
        lines.append(
            "  "
            + style.paint(
                f"区间 {human_price(trend['lowest'])} ~ {human_price(trend['highest'])}", "90"
            )
        )
    else:
        lines.append("  当前数据源未提供历史行情（trend.available = false）。")

    lines.append("")
    lines.append(_section(style, "推荐"))
    for rec in result["recommendations"]:
        product = rec["product"]
        label = pad(f"[{rec['label']}]", 12)
        lines.append(
            "  "
            + style.paint(label, "1;33")
            + truncate(product["title"], 34)
            + "  "
            + human_price(product["effective_price"])
            + " · "
            + _platform(style, product["platform"])
            + f" · 综合 {rec['score']:.1f}"
        )
        for reason in rec["reasons"]:
            lines.append("      " + style.paint("· ", "90") + reason)
        lines.append("")

    lines.append(_section(style, "清洗记录"))
    lines.append(
        f"  同款合并 {summary['duplicate_removed']} · 异常剔除 {summary['outlier_removed']} · "
        f"无效 {summary['invalid_removed']} · 合计 {summary['removed_count']}"
    )
    for item in result["removed"][:8]:
        lines.append(
            "   "
            + style.paint(f"[{item['platform_name']}]", "90")
            + " "
            + truncate(item["title"], 30)
            + " "
            + human_price(item["effective_price"])
            + " → "
            + item["reason"]
        )
    if len(result["removed"]) > 8:
        lines.append(f"   … 另有 {len(result['removed']) - 8} 条，详见 --json 导出。")

    lines.append("")
    lines.append(_section(style, "结论"))
    lines.append("  " + result["narrative"])
    lines.append("")
    lines.append("─" * 68)
    lines.append(
        "PriceRadar v"
        + meta["version"]
        + " · © 2026 巴拿拿猫 (BananaCat) · Banana.design · MIT License"
    )
    lines.append(f"build {BANANA_DESIGN_BUILD_SIGNATURE} · 数据仅用于演示，实际价格以商品页面为准")
    return "\n".join(lines)
