# SPDX-License-Identifier: MIT
# SPDX-FileCopyrightText: 2026 巴拿拿猫 (BananaCat) · Banana.design
"""确定性模拟数据源：sha1 种子驱动，33 条原始记录。"""

from __future__ import annotations

import hashlib
import math
import random
from datetime import datetime
from typing import Any

from ..models import platform_name
from ..normalize import human_sales
from .base import BaseSource

# (品牌, 型号, 参考价)
CATALOG: dict[str, dict[str, Any]] = {
    "keyboard": {
        "label": "机械键盘",
        "aliases": ["机械键盘", "键盘"],
        "items": [
            ("罗技", "G713 机械键盘", 899),
            ("罗技", "K845 机械键盘", 399),
            ("雷蛇", "黑寡妇蜘蛛V4 机械键盘", 1099),
            ("雷蛇", "猎魂光蛛V3 机械键盘", 1299),
            ("樱桃", "MX3.0S 机械键盘", 599),
            ("樱桃", "MX8.2 无线机械键盘", 1599),
            ("杜伽", "K320 机械键盘", 459),
            ("阿米洛", "花旦娘 机械键盘", 1580),
            ("腹灵", "F12 机械键盘", 349),
            ("IQUNIX", "F97 机械键盘", 899),
            ("酷冷至尊", "CK351 机械键盘", 299),
            ("Keychron", "K8 Pro 机械键盘", 899),
        ],
    },
    "headphone": {
        "label": "降噪耳机",
        "aliases": ["降噪耳机", "耳机"],
        "items": [
            ("索尼", "WH-1000XM5 降噪耳机", 2299),
            ("索尼", "WF-1000XM5 降噪耳机", 1699),
            ("苹果", "AirPods Pro 2 降噪耳机", 1899),
            ("苹果", "AirPods 4 降噪耳机", 1299),
            ("博士", "QC Ultra 降噪耳机", 2799),
            ("博士", "QC45 降噪耳机", 1599),
            ("森海塞尔", "Momentum 4 降噪耳机", 1799),
            ("铁三角", "ATH-M50xBT2 降噪耳机", 1299),
            ("漫步者", "W820NB 降噪耳机", 399),
            ("小米", "Buds 4 Pro 降噪耳机", 699),
            ("华为", "FreeBuds Pro 3 降噪耳机", 1099),
            ("声阔", "Life Q35 降噪耳机", 599),
        ],
    },
    "coffee": {
        "label": "咖啡豆",
        "aliases": ["咖啡豆", "咖啡"],
        "items": [
            ("三顿半", "精品冻干咖啡", 269),
            ("星巴克", "早餐综合咖啡豆", 108),
            ("蓝瓶咖啡", "海耶斯谷咖啡豆", 158),
            ("明谦", "意式拼配咖啡豆", 88),
            ("治光师", "野草莓咖啡豆", 98),
            ("Fisher", "耶加雪菲咖啡豆", 128),
            ("前街", "云南日晒咖啡豆", 69),
            ("瑞幸", "挂耳咖啡", 59),
            ("Illy", "意式浓缩咖啡豆", 138),
            ("Lavazza", "金装咖啡豆", 99),
            ("辛鹿", "曼特宁咖啡豆", 79),
            ("山姆", "会员咖啡豆", 118),
        ],
    },
    "shoes": {
        "label": "跑鞋",
        "aliases": ["跑鞋", "鞋"],
        "items": [
            ("耐克", "Air Zoom Pegasus 41 跑鞋", 899),
            ("耐克", "Vaporfly 3 跑鞋", 1699),
            ("阿迪达斯", "Ultraboost 22 跑鞋", 1299),
            ("阿迪达斯", "Adizero Boston 12 跑鞋", 999),
            ("亚瑟士", "Gel-Kayano 31 跑鞋", 1290),
            ("亚瑟士", "Novablast 4 跑鞋", 899),
            ("索康尼", "胜利21 跑鞋", 1399),
            ("布鲁克斯", "Ghost 16 跑鞋", 899),
            ("李宁", "飞电4 Challenger 跑鞋", 799),
            ("特步", "160X 5.0 跑鞋", 899),
            ("安踏", "马赫4 跑鞋", 499),
            ("361°", "飞飚2 跑鞋", 599),
        ],
    },
    "phone": {
        "label": "手机",
        "aliases": ["手机"],
        "items": [
            ("苹果", "iPhone 16 Pro", 7999),
            ("苹果", "iPhone 16", 5999),
            ("华为", "Mate 70 Pro", 6499),
            ("华为", "Pura 70", 5499),
            ("小米", "小米 15", 4299),
            ("小米", "小米 14 Ultra", 5499),
            ("OPPO", "Find X8", 4199),
            ("vivo", "X200 Pro", 5299),
            ("荣耀", "Magic7", 4499),
            ("三星", "Galaxy S24 Ultra", 9699),
            ("一加", "一加 13", 4499),
            ("realme", "GT7 Pro", 3599),
        ],
    },
}

GENERIC_BRANDS = ["京造", "网易严选", "优选", "简物", "本初", "拓行", "恒选", "素造", "南粟", "白鲸"]
GENERIC_VARIANTS = [
    "标准版",
    "升级版",
    "Pro",
    "Max",
    "青春版",
    "旗舰版",
    "轻享版",
    "尊享版",
    "Air",
    "Plus",
    "Mini",
    "Ultra",
]

PLATFORM_PRICE_FACTOR = {"jd": 1.06, "taobao": 1.0, "pdd": 0.87}
PLATFORM_SALES_FACTOR = {"jd": 1.2, "taobao": 1.0, "pdd": 1.65}
PLATFORM_RATING_RANGE = {
    "jd": (4.72, 4.96),
    "taobao": (4.55, 4.90),
    "pdd": (4.42, 4.86),
}

_MARKET_CACHE: dict[str, list[float]] = {}


def _seed(text: str) -> int:
    return int(hashlib.sha1(text.encode("utf-8")).hexdigest()[:16], 16)


def _catalog_for(keyword: str) -> tuple[str, str, list[tuple[str, str, int]]]:
    """返回 (分类 key, 分类标签, 商品三元组列表)。"""
    for slug, data in CATALOG.items():
        if any(alias in keyword for alias in data["aliases"]):
            return slug, data["label"], list(data["items"])
    rng = random.Random(_seed("catalog|" + keyword))
    items = []
    for index in range(12):
        brand = GENERIC_BRANDS[index % len(GENERIC_BRANDS)]
        variant = GENERIC_VARIANTS[index % len(GENERIC_VARIANTS)]
        price = max(79, round(rng.uniform(99, 1999) / 10) * 10 - 1)
        items.append((brand, f"{keyword} {variant}", price))
    return "generic", keyword, items


def _market_factor(keyword: str) -> list[float]:
    """按关键词共享的 30 日行情因子：温和下行 + 促销凹点 + 最后 3 天走低。"""
    if keyword in _MARKET_CACHE:
        return _MARKET_CACHE[keyword]
    rng = random.Random(_seed("market|" + keyword))
    values = []
    for i in range(30):
        trend = -0.04 * (i / 29.0)
        promo_dip = -0.10 * math.exp(-((i - 17) ** 2) / 8.0)
        tail_drop = -0.05 * max(0.0, (i - 26) / 3.0)
        noise = rng.uniform(-0.006, 0.006)
        values.append(1.0 + trend + promo_dip + tail_drop + noise)
    _MARKET_CACHE[keyword] = values
    return values


def _history_factor(keyword: str, platform: str, product_id: str) -> list[float]:
    base = _market_factor(keyword)
    rng = random.Random(_seed(f"hist|{keyword}|{platform}|{product_id}"))
    series = [base[i] * rng.uniform(0.992, 1.008) for i in range(30)]
    last = series[-1]
    return [round(x / last, 8) for x in series]


def _make_id(rng: random.Random, platform: str) -> str:
    if platform == "jd":
        return str(rng.randint(1, 9)) + "".join(str(rng.randint(0, 9)) for _ in range(9))
    if platform == "taobao":
        return str(rng.randint(1, 9)) + "".join(str(rng.randint(0, 9)) for _ in range(11))
    return str(rng.randint(1, 9)) + "".join(str(rng.randint(0, 9)) for _ in range(6))


def _url(platform: str, product_id: str) -> str:
    if platform == "jd":
        return f"https://item.jd.com/{product_id}.html"
    if platform == "taobao":
        return f"https://item.taobao.com/item.htm?id={product_id}"
    return f"https://mobile.yangkeduo.com/goods.html?goods_id={product_id}"


def _price_text(value: float) -> str:
    return f"¥{value:,.2f}"


class MockSource(BaseSource):
    """确定性模拟源，便于离线演示与测试。"""

    name = "mock"

    def fetch(self, keyword: str, platforms: list[str], limit: int = 9) -> list[dict[str, Any]]:
        _, label, items = _catalog_for(keyword)
        limit = max(1, int(limit))
        records: list[dict[str, Any]] = []
        for platform in platforms:
            records.extend(self._platform_records(keyword, label, items, platform, limit))
        return records

    def _platform_records(
        self,
        keyword: str,
        label: str,
        items: list[tuple[str, str, int]],
        platform: str,
        limit: int,
    ) -> list[dict[str, Any]]:
        rng = random.Random(_seed(f"{keyword}|{platform}"))
        price_factor = PLATFORM_PRICE_FACTOR[platform]
        sales_factor = PLATFORM_SALES_FACTOR[platform]
        rating_low, rating_high = PLATFORM_RATING_RANGE[platform]
        collected_at = datetime.now().isoformat(timespec="seconds")

        count = min(limit, len(items))
        picked = rng.sample(items, count)
        records: list[dict[str, Any]] = []

        for brand, model, base_price in picked:
            price = max(9.0, float(round(base_price * price_factor * rng.uniform(0.93, 1.08) / 10) * 10 - 1))
            list_price = float(round(price * rng.uniform(1.15, 1.35) / 10) * 10 - 1)
            if list_price <= price:
                list_price = price + 10
            coupon = float(
                rng.choices([0, 10, 20, 30, 50, 80, 100, 150], [40, 12, 14, 12, 10, 6, 4, 2], k=1)[0]
            )
            if coupon > price * 0.35:
                coupon = 0.0

            tier = rng.choices(["low", "mid", "high"], [45, 40, 15], k=1)[0]
            if tier == "low":
                base_sales = rng.randint(80, 900)
            elif tier == "mid":
                base_sales = rng.randint(1000, 9000)
            else:
                base_sales = rng.randint(12000, 90000)
            sales = max(1, int(base_sales * sales_factor * rng.uniform(0.85, 1.15)))

            if rng.random() < 0.08:
                rating: float | None = None
                rating_text = "暂无评分"
            else:
                rating = round(rng.uniform(rating_low, rating_high), 2)
                if rng.random() < 0.12:
                    percent = int(round(rating * 20))
                    rating = round(percent / 20.0, 2)
                    rating_text = f"{percent}%"
                else:
                    rating_text = f"{rating:.2f}"

            shop = self._shop(brand, platform)
            product_id = _make_id(rng, platform)
            tags = [label, {"jd": "自营", "taobao": "包邮", "pdd": "百亿补贴"}[platform]]
            title = f"{brand} {model}"
            records.append(
                self._record(
                    platform=platform,
                    title=title,
                    price=price,
                    list_price=list_price,
                    coupon=coupon,
                    sales=sales,
                    rating=rating,
                    rating_text=rating_text,
                    shop=shop,
                    product_id=product_id,
                    tags=tags,
                    collected_at=collected_at,
                    keyword=keyword,
                )
            )

        # 同店同款重复商品：标题带【官方正品】，便宜 3%-7%
        origin = rng.choice(records)
        origin_price = float(origin["_price_value"])
        origin_list = float(origin["_list_price_value"])
        origin_coupon = float(origin["_coupon_value"])
        origin_sales = int(origin["_sales_value"])
        duplicate_price = max(9.0, float(round(origin_price * rng.uniform(0.93, 0.97))))
        duplicate_id = _make_id(rng, platform)
        duplicate = self._record(
            platform=platform,
            title=f"【官方正品】{origin['title']} 官方旗舰店",
            price=duplicate_price,
            list_price=origin_list,
            coupon=origin_coupon,
            sales=max(1, int(origin_sales * rng.uniform(0.35, 0.7))),
            rating=origin.get("_rating_value"),
            rating_text=origin["rating_text"],
            shop=origin["shop"],
            product_id=duplicate_id,
            tags=list(origin["tags"]) + ["同款"],
            collected_at=collected_at,
            keyword=keyword,
        )
        records.append(duplicate)

        # 廉价配件/引流款：约为中位到手价的 3%
        effective_prices = []
        for record in records:
            price = float(record["_price_value"])
            coupon = float(record["_coupon_value"])
            effective_prices.append(max(price - coupon, 0.01))
        effective_prices.sort()
        median = effective_prices[len(effective_prices) // 2]
        accessory_price = max(1.0, round(median * 0.03, 2))
        accessory_id = _make_id(rng, platform)
        accessory = self._record(
            platform=platform,
            title=f"{keyword} 通用配件 收纳包 清洁套装",
            price=accessory_price,
            list_price=round(accessory_price * 2, 2),
            coupon=0.0,
            sales=rng.randint(3000, 30000),
            rating=round(rng.uniform(4.5, 4.9), 2),
            rating_text=None,
            shop="数码配件专营店",
            product_id=accessory_id,
            tags=["配件"],
            collected_at=collected_at,
            keyword=keyword,
        )
        records.append(accessory)
        for record in records:
            for private_key in (
                "_price_value",
                "_list_price_value",
                "_coupon_value",
                "_rating_value",
                "_sales_value",
            ):
                record.pop(private_key, None)
        return records

    def _shop(self, brand: str, platform: str) -> str:
        if platform == "jd":
            return f"{brand}京东自营旗舰店"
        if platform == "taobao":
            return f"{brand}官方旗舰店"
        return f"{brand}百亿补贴店"

    def _record(
        self,
        *,
        platform: str,
        title: str,
        price: float,
        list_price: float,
        coupon: float,
        sales: int,
        rating: float | None,
        rating_text: str | None,
        shop: str,
        product_id: str,
        tags: list[str],
        collected_at: str,
        keyword: str,
    ) -> dict[str, Any]:
        return {
            "platform": platform,
            "title": title,
            "price_text": _price_text(price),
            "list_price_text": _price_text(list_price),
            "coupon_text": f"¥{coupon:,.0f}" if coupon else "",
            "sales_text": human_sales(sales) + "+",
            "rating_text": rating_text if rating_text is not None else ("暂无评分" if rating is None else f"{rating:.2f}"),
            "shop": shop,
            "url": _url(platform, product_id),
            "product_id": product_id,
            "tags": list(tags),
            "collected_at": collected_at,
            "history_factor": _history_factor(keyword, platform, product_id),
            "source": "mock",
            "platform_name": platform_name(platform),
            "_price_value": price,
            "_list_price_value": list_price,
            "_coupon_value": coupon,
            "_rating_value": rating,
            "_sales_value": sales,
        }
