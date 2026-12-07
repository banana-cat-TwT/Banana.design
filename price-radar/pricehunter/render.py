# SPDX-License-Identifier: MIT
# SPDX-FileCopyrightText: 2026 巴拿拿猫 (BananaCat) · Banana.design
"""终端可视化：无第三方依赖的表格、条形图、迷你折线图。"""

from __future__ import annotations

import os
import shutil
import sys
import unicodedata

from .models import PLATFORMS
from .normalize import human_price, human_sales

RESET = "\033[0m"
DIM = "\033[2m"
BOLD = "\033[1m"
LIME = "\033[38;5;154m"
GREEN = "\033[38;5;114m"
YELLOW = "\033[38;5;221m"
RED = "\033[38;5;203m"
CYAN = "\033[38;5;80m"
GRAY = "\033[38;5;245m"
PLATFORM_COLORS = {"jd": "\033[38;5;203m", "taobao": "\033[38;5;214m", "pdd": "\033[38;5;205m"}
SPARKS = "▁▂▃▄▅▆▇█"


class Style:
    def __init__(self, enabled: bool):
        self.enabled = enabled

    def __call__(self, text: str, code: str) -> str:
        if not self.enabled or not code:
            return text
        return f"{code}{text}{RESET}"


def _width(text: str) -> int:
    width = 0
    for char in text:
        if unicodedata.combining(char):
            continue
        width += 2 if unicodedata.east_asian_width(char) in ("W", "F") else 1
    return width


def _truncate(text: str, width: int) -> str:
    if _width(text) <= width:
        return text
    out: list[str] = []
    used = 0
    for char in text:
        char_width = 2 if unicodedata.east_asian_width(char) in ("W", "F") else 1
        if used + char_width > width - 1:
            break
        out.append(char)
        used += char_width
    return "".join(out) + "…"


def _pad(text: str, width: int, align: str = "left") -> str:
    text = _truncate(text, width)
    space = max(width - _width(text), 0)
    if align == "right":
        return " " * space + text
    if align == "center":
        left = space // 2
        return " " * left + text + " " * (space - left)
    return text + " " * space


def _rule(label: str, style: Style, width: int = 96) -> str:
    title = f"▍{label}"
    line = "─" * max(width - _width(title) - 1, 3)
    return style(title, LIME + BOLD) + " " + style(line, GRAY)


def _spark(values: list[float]) -> str:
    if not values:
        return ""
    low, high = min(values), max(values)
    span = high - low or 1
    return "".join(SPARKS[int((v - low) / span * (len(SPARKS) - 1))] for v in values)


def _bar(value: float, max_value: float, width: int = 22) -> str:
    filled = int(round(value / max_value * width)) if max_value else 0
    return "█" * filled + "░" * (width - filled)


def _platform_badge(code: str, name: str, style: Style) -> str:
    return style(_pad(name, 6, "center"), PLATFORM_COLORS.get(code, GRAY) + BOLD)


def banner(style: Style) -> str:
    line = "─" * 78
    lines = [
        "",
        style("  PRICE RADAR", LIME + BOLD) + style("  · 电商商品比价雷达 v1.0", DIM),
        style("  " + line, GRAY),
        style("  采集 · 清洗 · 对比 · 趋势 · 性价比推荐", DIM),
        "",
    ]
    return "\n".join(lines)


def render_header(result: dict, style: Style) -> str:
    meta = result["meta"]
    names = " · ".join(meta["platform_names"].values())
    rows = [
        ("关键词", style(meta["keyword"], BOLD)),
        ("平台", names),
        ("数据源", meta["source"] + ("（示例数据）" if meta["source"] == "mock" else "")),
        ("生成时间", meta["generated_at"] + f"  耗时 {meta['elapsed_ms']}ms"),
    ]
    lines = [style("  ┌ 本次采集", DIM)]
    for key, value in rows:
        lines.append("  │ " + style(_pad(key, 10), GRAY) + value)
    lines.append(style("  └" + "─" * 74, DIM))
    return "\n".join(lines)


def render_summary(result: dict, style: Style) -> str:
    s = result["summary"]
    first = [
        style("  采集 ", DIM) + style(str(s["raw_count"]), BOLD)
        + style(" 件  →  清洗保留 ", DIM) + style(str(s["clean_count"]), LIME + BOLD)
        + style(f" 件（重复合并 {s['duplicate_removed']} · 异常剔除 {s['outlier_removed']}）", DIM),
        style("  到手价 ", DIM) + style(f"{human_price(s['min_price'])} ~ {human_price(s['max_price'])}", BOLD)
        + style(f"   中位 {human_price(s['median_price'])}   均价 {human_price(s['mean_price'])}", DIM)
        + style(f"   价格跨度 {s['price_spread_pct']}%", YELLOW),
        style("  店铺均分 ", DIM) + style(f"{s['avg_rating']:.2f}", BOLD)
        + style("   月销合计 ", DIM) + style(human_sales(s["total_sales"]), BOLD),
        style("  结论 ", DIM) + result["narrative"],
    ]
    return _rule("总览", style) + "\n" + "\n".join(first)


def render_comparison(result: dict, style: Style) -> str:
    rows = []
    for entry in result["comparison"]["platforms"]:
        rows.append(
            [
                (_platform_badge(entry["platform"], entry["name"], style), None),
                (_pad(str(entry["count"]), 4, "right"), None),
                (_pad(human_price(entry["min_price"]), 8, "right"), LIME + BOLD),
                (_pad(human_price(entry["avg_price"]), 9, "right"), None),
                (_pad(human_price(entry["median_price"]), 9, "right"), None),
                (_pad(f"{entry['avg_rating']:.2f}", 6, "right"), None),
                (_pad(human_sales(entry["total_sales"]), 7, "right"), None),
                (_spark(entry["spark"]), CYAN),
            ]
        )
    header = [
        ("平台", 6, "left"), ("在售", 4, "right"), ("最低价", 8, "right"), ("均价", 9, "right"),
        ("中位价", 9, "right"), ("评分", 6, "right"), ("月销", 7, "right"), ("30天", 30, "left"),
    ]
    gap = result["comparison"]["price_gap"]
    cheapest = result["comparison"]["cheapest_platform_name"]
    priciest = PLATFORMS[result["comparison"]["priciest_platform"]]["name"]
    conclusion = style(
        f"  {cheapest}最低价较{priciest}低 {human_price(gap['amount'])}（-{gap['pct']}%），价差显著。",
        YELLOW,
    )
    return _rule("平台对比", style) + "\n" + _table(header, rows, style) + "\n" + conclusion


def _table(header: list[tuple[str, int, str]], rows: list[list[tuple[str, str | None]]], style: Style) -> str:
    head = "  " + "  ".join(style(_pad(title, width, align), GRAY + BOLD) for title, width, align in header)
    lines = [head, style("  " + "  ".join("─" * width for _, width, _ in header), DIM)]
    for row in rows:
        cells = []
        for (text, code) in row:
            cells.append(style(text, code) if code else text)
        lines.append("  " + "  ".join(cells))
    return "\n".join(lines)


def render_ranking(result: dict, style: Style, top: int = 12) -> str:
    products = result["products"]
    term_width = shutil.get_terminal_size((118, 24)).columns
    title_width = max(24, min(46, term_width - 74))
    rows = []
    for index, product in enumerate(products[:top], start=1):
        badge_text = " · ".join(product["badges"][:2])
        rows.append(
            [
                (_pad(str(index), 3, "right"), GRAY),
                (_platform_badge(product["platform"], product["platform_name"], style), None),
                (_pad(product["title"], title_width), None),
                (_pad(human_price(product["effective_price"]), 9, "right"), LIME + BOLD),
                (_pad(f"-{int(product['coupon'])}" if product["coupon"] else "—", 5, "right"), distinct_color(product, style)),
                (_pad(human_sales(product["sales"]), 7, "right"), None),
                (_pad(f"{product['rating']:.1f}", 5, "right"), None),
                (_pad(badge_text, 24), YELLOW),
            ]
        )
    header = [
        ("#", 3, "right"), ("平台", 6, "left"), ("商品", title_width, "left"), ("到手价", 9, "right"),
        ("券", 5, "right"), ("月销", 7, "right"), ("评分", 5, "right"), ("标记", 24, "left"),
    ]
    rest = len(products) - min(top, len(products))
    footer = style(f"  按到手价升序 · 展示 {min(top, len(products))}/{len(products)} 件", DIM)
    if rest > 0:
        footer += style(f"，其余 {rest} 件见 JSON / CSV 导出或 --top 参数。", DIM)
    return _rule("价格排行", style) + "\n" + _table(header, rows, style) + "\n" + footer


def distinct_color(product: dict, style: Style) -> str:
    if product["coupon"] >= 30:
        return RED
    return GREEN


def render_distribution(result: dict, style: Style) -> str:
    products = result["products"]
    prices = [p["effective_price"] for p in products]
    low, high = min(prices), max(prices)
    buckets = 5
    step = (high - low) / buckets if high > low else 1
    counts = [0] * buckets
    detail = [[] for _ in range(buckets)]
    for product in products:
        index = min(int((product["effective_price"] - low) / step), buckets - 1) if step else 0
        counts[index] += 1
        detail[index].append(product["platform_name"])
    lines = []
    maximum = max(counts) or 1
    for index, count in enumerate(counts):
        left = low + step * index
        right = low + step * (index + 1)
        label = f"{human_price(left)}-{human_price(right)}"
        split = " / ".join(f"{code}{detail[index].count(code)}" for code in ("京东", "淘宝", "拼多多") if code in detail[index])
        lines.append(
            "  " + style(_pad(label, 18), GRAY)
            + style(_bar(count, maximum), LIME) + style(f"  {count}", BOLD)
            + style(f"  {split}", DIM)
        )
    return _rule("价格带分布", style) + "\n" + "\n".join(lines)


def render_trend(result: dict, style: Style) -> str:
    trend = result["trend"]
    if not trend.get("available"):
        return _rule("30 天价格趋势", style) + "\n  " + style("历史数据不足，无法绘制趋势。", DIM)
    market = trend["series"]["market"]
    change7 = trend["changes"]["7d"]
    change30 = trend["changes"]["30d"]
    pos = trend["position_pct"]
    tag = "低位" if pos <= 30 else ("中位" if pos <= 70 else "高位")
    tag_color = GREEN if pos <= 30 else (YELLOW if pos <= 70 else RED)

    lines = []
    for code, name in (("jd", "京东"), ("taobao", "淘宝"), ("pdd", "拼多多")):
        if code in trend["series"]:
            series = trend["series"][code]
            lines.append(
                "  " + _platform_badge(code, name, style)
                + "  " + style(_spark(series[-40:]), PLATFORM_COLORS.get(code, GRAY))
                + style(f"  当前 {human_price(series[-1])}", DIM)
            )
    lines.append("")
    lines.append(
        "  " + style("市场最低", BOLD)
        + "  " + style(_spark(market), LIME)
        + style(f"   当前 {human_price(trend['current'])}", LIME + BOLD)
        + style(f"   30日 {change30:+.1f}%   7日 {change7:+.1f}%", GREEN if change30 <= 0 else RED)
        + "   " + style(f"{pos}% 分位 · {tag}", tag_color + BOLD)
    )
    lines.append(
        "  " + style(
            f"30天区间 {human_price(trend['lowest']['price'])} ~ {human_price(trend['highest']['price'])}"
            f"   最低点 {trend['lowest']['date']}   均价 {human_price(trend['average'])}",
            DIM,
        )
    )
    return _rule("30 天价格趋势", style) + "\n" + "\n".join(lines)


def render_recommendations(result: dict, style: Style) -> str:
    icons = {"value": "★", "sales": "◆", "rating": "●", "history": "▼"}
    colors = {"value": LIME, "sales": YELLOW, "rating": CYAN, "history": GREEN}
    lines = []
    for item in result["recommendations"]:
        product = item["product"]
        lines.append(
            "  " + style(icons.get(item["type"], "★") + " " + item["label"], colors.get(item["type"], LIME) + BOLD)
            + "  " + style(human_price(product["effective_price"]), BOLD)
            + style(f"  ({product['platform_name']} · {product['shop']})", DIM)
            + style(f"   综合 {item['score']:.0f} 分", DIM)
        )
        lines.append("    " + _truncate(product["title"], 88))
        lines.append("    " + style(" · ".join(item["reasons"][:2]), DIM))
        lines.append("    " + style(product["url"], GRAY))
        lines.append("")
    return _rule("性价比推荐", style) + "\n" + "\n".join(lines).rstrip()


def render_cleaning(result: dict, style: Style) -> str:
    removed = result["removed"]
    if not removed:
        return _rule("清洗记录", style) + "\n  " + style("没有需要合并或剔除的记录。", DIM)
    lines = []
    for item in removed[:6]:
        tag = "合并" if item["action"] == "merged" else "剔除"
        tag_color = CYAN if item["action"] == "merged" else RED
        lines.append(
            "  " + style(f"[{tag}]", tag_color)
            + " " + style(f"{item['platform_name']} · {item['title']}", BOLD)
            + style(f"  {human_price(item['price'])}", DIM)
            + "\n        " + style(item["reason"], DIM)
        )
    if len(removed) > 6:
        lines.append("  " + style(f"… 共 {len(removed)} 条清洗记录，完整内容见 JSON 导出的 removed 字段。", DIM))
    return _rule("清洗记录", style) + "\n" + "\n".join(lines)


def render(result: dict, style: Style, top: int = 12) -> str:
    blocks = [
        render_summary(result, style),
        render_comparison(result, style),
        render_ranking(result, style, top),
        render_distribution(result, style),
        render_trend(result, style),
        render_recommendations(result, style),
        render_cleaning(result, style),
    ]
    return "\n\n".join(blocks)


def make_style(no_color: bool = False) -> Style:
    enabled = not no_color and os.environ.get("NO_COLOR") is None and (
        sys.stdout.isatty() or os.environ.get("FORCE_COLOR") is not None
    )
    return Style(enabled)
