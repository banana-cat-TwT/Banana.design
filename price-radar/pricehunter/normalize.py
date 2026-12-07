# SPDX-License-Identifier: MIT
# SPDX-FileCopyrightText: 2026 巴拿拿猫 (BananaCat) · Banana.design
"""文本与数字标准化：真实抓取场景里最脏的一层，先在这里收敛。"""

from __future__ import annotations

import re
import unicodedata

# 促销噪音词：归一化标题时剥离，避免“同款不同前缀”躲过去重
PROMO_TOKENS = [
    "官方正品", "官方旗舰", "旗舰店", "官方", "正品", "包邮", "秒杀", "限时",
    "新品", "新款", "2026新款", "2025新款", "券后", "到手价", "特价", "直降",
    "买一送一", "赠品", "国补", "百亿补贴", "品牌自营", "自营", "hot", "爆款",
]

_FULLWIDTH = str.maketrans(
    "０１２３４５６７８９．，：；（）【】《》％＋－／",
    "0123456789.,:;()[]<>%-/+",
)
_SPACE_RE = re.compile(r"\s+")
_TAG_RE = re.compile(r"<[^>]+>")
_NON_WORD_RE = re.compile(r"[^\w\u4e00-\u9fff]+")


def normalize_text(text: str) -> str:
    """全角转半角、去 HTML、压缩空白。"""
    text = unicodedata.normalize("NFKC", str(text or ""))
    text = text.translate(_FULLWIDTH)
    text = _TAG_RE.sub(" ", text)
    text = _SPACE_RE.sub(" ", text)
    return text.strip()


_PROMO_SET = {t.lower() for t in PROMO_TOKENS}


def _strip_promo_brackets(text: str) -> str:
    """去掉【官方正品】【包邮】这类纯促销包裹，保留【三模】等有效信息。"""

    def repl(match: re.Match[str]) -> str:
        inner = match.group(1).strip().lower()
        return " " if inner in _PROMO_SET else match.group(0)

    return re.sub(r"[【\[（(]([^】\]）)]{1,8})[】\]）)]", repl, text)


def clean_title(title: str) -> str:
    """用于展示的轻清洗：保留规格信息，只去掉噪音符号。"""
    title = normalize_text(title)
    title = _strip_promo_brackets(title)
    title = re.sub(r"\s+", " ", title).strip(" -—|·")
    return title[:160]


def norm_title(title: str) -> str:
    """用于去重的重清洗：剥离促销词、标点与规格顺序差异。"""
    text = normalize_text(title).lower()
    for token in PROMO_TOKENS:
        text = text.replace(token.lower(), " ")
    text = _NON_WORD_RE.sub("", text)
    return text


def title_tokens(title: str) -> set[str]:
    """中英混排的轻量 token：中文二元组 + 英文/数字词。"""
    norm = norm_title(title)
    tokens: set[str] = set()
    latin = re.findall(r"[a-z]+|\d+(?:\.\d+)?", norm)
    tokens.update(latin)
    cjk = re.sub(r"[a-z0-9.]", "", norm)
    tokens.update(cjk[i : i + 2] for i in range(len(cjk) - 1))
    if len(cjk) == 1:
        tokens.add(cjk)
    return tokens


def jaccard(a: set[str], b: set[str]) -> float:
    if not a or not b:
        return 0.0
    inter = len(a & b)
    union = len(a | b)
    return inter / union if union else 0.0


def parse_price(value: object) -> float:
    """解析 '¥1,299.00' / '1299元' / 1299 等价格文本。"""
    if isinstance(value, (int, float)):
        return round(float(value), 2)
    text = normalize_text(str(value or ""))
    match = re.search(r"\d+(?:\.\d+)?", text.replace(",", ""))
    return round(float(match.group()), 2) if match else 0.0


def parse_sales(value: object) -> int:
    """解析 '2.3万+' / '1.2w' / '500+' / 500 等销量文本。"""
    if isinstance(value, (int, float)):
        return max(int(value), 0)
    text = normalize_text(str(value or "")).replace(",", "").lower()
    match = re.search(r"(\d+(?:\.\d+)?)\s*(万|w|千|k)?", text)
    if not match:
        return 0
    number = float(match.group(1))
    unit = match.group(2)
    if unit in ("万", "w"):
        number *= 10000
    elif unit in ("千", "k"):
        number *= 1000
    return max(int(round(number)), 0)


def parse_rating(value: object) -> float:
    """店铺评分统一到 0-5；传入百分制时自动换算。"""
    if isinstance(value, (int, float)):
        rating = float(value)
    else:
        match = re.search(r"\d+(?:\.\d+)?", str(value or ""))
        rating = float(match.group()) if match else 0.0
    if rating > 5:
        rating = rating / 20 if rating <= 100 else 0.0
    return round(min(max(rating, 0.0), 5.0), 2)


def human_price(value: float) -> str:
    if value is None:
        return "-"
    if float(value).is_integer():
        return f"¥{int(value):,}"
    return f"¥{value:,.2f}"


def human_sales(value: int) -> str:
    if value >= 10000:
        return f"{value / 10000:.1f}万"
    return str(value)
