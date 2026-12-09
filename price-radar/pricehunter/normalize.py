# SPDX-License-Identifier: MIT
# SPDX-FileCopyrightText: 2026 巴拿拿猫 (BananaCat) · Banana.design
"""字段归一化：全角转半角、价格/销量/评分解析、标题清洗与相似度。"""

from __future__ import annotations

import html
import re

PROMO_WORDS = [
    "官方正品",
    "官方旗舰店",
    "旗舰店",
    "官方",
    "正品",
    "自营",
    "直营",
    "专卖",
    "包邮",
    "限时",
    "秒杀",
    "预售",
    "新品上市",
    "新品",
    "现货",
    "当天发货",
    "顺丰",
    "假一赔十",
    "正品保证",
    "百亿补贴",
    "补贴",
    "券后",
    "到手价",
    "立减",
    "满减",
    "热卖",
    "爆款",
    "官方标配",
    "支持分期",
    "免息",
    "赠品",
    "赠",
    "送",
]

_BRACKET_RE = re.compile(r"[【\[（(]([^】\]）)]*)[】\]）)]")
_TAG_RE = re.compile(r"<[^>]+>")
_TOKEN_RE = re.compile(r"[a-z0-9]+|[\u4e00-\u9fff]")


def to_halfwidth(text: str) -> str:
    """全角字符转半角。"""
    out: list[str] = []
    for ch in text:
        code = ord(ch)
        if code == 0x3000:
            out.append(" ")
        elif 0xFF01 <= code <= 0xFF5E:
            out.append(chr(code - 0xFEE0))
        elif ch == "￥":
            out.append("¥")
        else:
            out.append(ch)
    return "".join(out)


def strip_html(text: str) -> str:
    if not text:
        return ""
    return _TAG_RE.sub(" ", html.unescape(str(text)))


def _is_promo_segment(segment: str) -> bool:
    seg = segment.strip()
    if not seg:
        return False
    return any(word in seg for word in PROMO_WORDS)


def clean_title(title: str) -> str:
    """清洗展示标题：去 HTML、全角转半角、去促销括号与促销词。"""
    text = to_halfwidth(strip_html(title or ""))
    text = _BRACKET_RE.sub(lambda m: "" if _is_promo_segment(m.group(1)) else m.group(1), text)
    for word in PROMO_WORDS:
        text = text.replace(word, "")
    text = re.sub(r"\s+", " ", text)
    text = re.sub(r"[|/\\·•,，、]+", " ", text)
    return text.strip(" -_")


def title_tokens(title: str) -> set[str]:
    """标题 token 二元组（bigram）集合。"""
    tokens = _TOKEN_RE.findall(clean_title(title).lower())
    if not tokens:
        return set()
    if len(tokens) == 1:
        return {tokens[0]}
    return {tokens[i] + tokens[i + 1] for i in range(len(tokens) - 1)}


def jaccard(a: str, b: str) -> float:
    set_a = title_tokens(a)
    set_b = title_tokens(b)
    if not set_a and not set_b:
        return 1.0
    if not set_a or not set_b:
        return 0.0
    return len(set_a & set_b) / len(set_a | set_b)


def parse_price(value: object) -> float | None:
    """解析 ¥1,299.00 / 1299 等价格文本。"""
    if value is None:
        return None
    if isinstance(value, (int, float)):
        return round(float(value), 2)
    text = to_halfwidth(strip_html(str(value))).replace(",", "")
    match = re.search(r"(\d+(?:\.\d+)?)", text)
    if not match:
        return None
    number = float(match.group(1))
    if "万" in text:
        number *= 10000
    return round(number, 2)


def parse_sales(value: object) -> int:
    """解析 2.3万+ / 5千 / 12k / 1,234 等销量文本。"""
    if value is None:
        return 0
    if isinstance(value, (int, float)):
        return int(value)
    text = to_halfwidth(strip_html(str(value))).replace(",", "").lower()
    match = re.search(r"(\d+(?:\.\d+)?)", text)
    if not match:
        return 0
    number = float(match.group(1))
    if "万" in text or "w" in text:
        number *= 10000
    elif "千" in text or "k" in text:
        number *= 1000
    return int(round(number))


def parse_rating(value: object) -> float | None:
    """解析 4.8 / 4.8分 / 98%（百分制换算为 5 分制）。"""
    if value is None:
        return None
    text = to_halfwidth(str(value)).strip()
    if text in ("", "-", "暂无", "无", "N/A", "null", "None"):
        return None
    match = re.search(r"(\d+(?:\.\d+)?)", text)
    if not match:
        return None
    number = float(match.group(1))
    if "%" in text:
        number = number / 20.0
    elif number > 5:
        number = number / 20.0 if number <= 100 else 5.0
    return round(min(max(number, 0.0), 5.0), 2)


def human_price(value: float) -> str:
    return f"¥{value:,.2f}"


def human_sales(value: int) -> str:
    value = int(value)
    if value >= 10000:
        return f"{value / 10000:.1f}万"
    if value >= 1000:
        return f"{value:,}"
    return str(value)
