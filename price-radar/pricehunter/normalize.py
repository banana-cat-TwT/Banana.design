# SPDX-License-Identifier: MIT
# SPDX-FileCopyrightText: 2026 巴拿拿猫 (BananaCat) · Banana.design
"""把采集到的文本字段解析成结构化数值，模拟真实抓取后的归一化流程。"""

from __future__ import annotations

import re
from typing import Any

_NUM_RE = re.compile(r"-?\d+(?:\.\d+)?")
_SALES_RE = re.compile(r"(\d+(?:\.\d+)?)\s*(万|w|W)?", re.IGNORECASE)

PLATFORM_ALIASES = {
    "jd": "jd",
    "京东": "jd",
    "jingdong": "jd",
    "taobao": "taobao",
    "淘宝": "taobao",
    "tmall": "taobao",
    "天猫": "taobao",
    "pdd": "pdd",
    "拼多多": "pdd",
    "pinduoduo": "pdd",
    "yangkeduo": "pdd",
}


def normalize_platform(value: str) -> str | None:
    return PLATFORM_ALIASES.get(str(value or "").strip().lower())


def parse_price(value: Any) -> float | None:
    """解析 "¥1,299.00"、"1299"、"￥ 99.9 元" 等价格文本。"""
    if value is None:
        return None
    if isinstance(value, (int, float)):
        return round(float(value), 2)
    text = str(value).strip()
    if not text:
        return None
    cleaned = (
        text.replace("¥", "")
        .replace("￥", "")
        .replace(",", "")
        .replace("，", "")
        .replace("元", "")
        .replace("起", "")
        .strip()
    )
    match = _NUM_RE.search(cleaned)
    if not match:
        return None
    try:
        return round(float(match.group(0)), 2)
    except ValueError:
        return None


def parse_sales(value: Any) -> int:
    """解析 "2.3万+"、"1.2w"、"12,000"、"500+" 等销量文本。"""
    if value is None:
        return 0
    if isinstance(value, (int, float)):
        return max(int(value), 0)
    text = str(value).strip().replace(",", "").replace("，", "")
    if not text:
        return 0
    match = _SALES_RE.search(text)
    if not match:
        return 0
    try:
        number = float(match.group(1))
    except ValueError:
        return 0
    if (match.group(2) or "").lower() in ("万", "w"):
        number *= 10000
    return max(int(round(number)), 0)


def parse_rating(value: Any) -> float:
    """解析 "4.8"、"4.8分"、数值评分；缺失或异常返回 0。"""
    if value is None:
        return 0.0
    if isinstance(value, (int, float)):
        rating = float(value)
    else:
        text = str(value).strip()
        if not text or text in {"-", "暂无", "无", "NaN", "null"}:
            return 0.0
        match = _NUM_RE.search(text.replace("分", ""))
        if not match:
            return 0.0
        try:
            rating = float(match.group(0))
        except ValueError:
            return 0.0
    if rating < 0:
        return 0.0
    return round(min(rating, 5.0), 2)


def parse_tags(value: Any) -> list[str]:
    if value is None:
        return []
    if isinstance(value, (list, tuple)):
        raw = list(value)
    elif isinstance(value, str):
        raw = re.split(r"[,，/|、\s]+", value)
    else:
        return []
    tags: list[str] = []
    for item in raw:
        text = str(item).strip()
        if text and text not in tags:
            tags.append(text)
    return tags


def parse_history(value: Any) -> list[float]:
    if not isinstance(value, (list, tuple)):
        return []
    result: list[float] = []
    for item in value:
        price = parse_price(item)
        if price is None:
            continue
        result.append(round(float(price), 2))
    return result[-30:]
