# SPDX-License-Identifier: MIT
# SPDX-FileCopyrightText: 2026 巴拿拿猫 (BananaCat) · Banana.design
"""确定性 Mock 数据源：同一关键词始终得到同一批商品、价格与历史曲线。"""

from __future__ import annotations

import hashlib
import random
import time
from datetime import date, datetime, timedelta
from typing import Any

from ..models import platform_name
from .base import BaseSource

PRICE_FACTORS = {"jd": 1.06, "taobao": 1.0, "pdd": 0.87}
SALES_FACTORS = {"jd": 1.2, "taobao": 1.0, "pdd": 1.65}
RATING_RANGES = {
    "jd": (4.72, 4.96),
    "taobao": (4.55, 4.90),
    "pdd": (4.42, 4.86),
}

CATALOGS: dict[str, dict[str, Any]] = {
    "keyboard": {
        "label": "机械键盘",
        "items": [
            {"name": "Keychron K8 Pro 三模热插拔机械键盘", "brand": "Keychron", "price": 699, "sales": 3200, "tags": ["三模", "热插拔"]},
            {"name": "狼蛛 F87 Pro 三模机械键盘", "brand": "狼蛛", "price": 279, "sales": 18000, "tags": ["三模", "热插拔"]},
            {"name": "腹灵 F12 客制化三模机械键盘", "brand": "腹灵", "price": 399, "sales": 9000, "tags": ["三模", "热插拔"]},
            {"name": "达尔优 A98 Pro 三模机械键盘", "brand": "达尔优", "price": 549, "sales": 12000, "tags": ["三模"]},
            {"name": "黑爵 AK873 热插拔机械键盘", "brand": "黑爵", "price": 299, "sales": 7000, "tags": ["热插拔"]},
            {"name": "杜伽 K320 热插拔机械键盘", "brand": "杜伽", "price": 459, "sales": 5000, "tags": ["热插拔"]},
            {"name": "高斯 HS108T 三模机械键盘", "brand": "高斯", "price": 389, "sales": 6000, "tags": ["三模"]},
            {"name": "RK R98 三模热插拔机械键盘", "brand": "RK", "price": 329, "sales": 15000, "tags": ["三模", "热插拔"]},
            {"name": "珂芝 K75 三模热插拔机械键盘", "brand": "珂芝", "price": 489, "sales": 8000, "tags": ["三模", "热插拔"]},
            {"name": "御斧 Y98 三模机械键盘", "brand": "御斧", "price": 599, "sales": 4000, "tags": ["三模"]},
            {"name": "阿米洛 花旦娘 热插拔机械键盘", "brand": "阿米洛", "price": 899, "sales": 2000, "tags": ["热插拔"]},
            {"name": "达尔优 EK87 热插拔机械键盘", "brand": "达尔优", "price": 199, "sales": 20000, "tags": ["热插拔"]},
        ],
        "accessory": ("键帽拔轴器清洁套装", "配件工坊", "数码配件专营店"),
    },
    "headphone": {
        "label": "降噪耳机",
        "items": [
            {"name": "Sony WH-1000XM5 头戴式降噪耳机", "brand": "Sony", "price": 2299, "sales": 8000, "tags": ["降噪"]},
            {"name": "Bose QC45 头戴式降噪耳机", "brand": "Bose", "price": 1799, "sales": 6000, "tags": ["降噪"]},
            {"name": "Apple AirPods Pro 2 主动降噪耳机", "brand": "Apple", "price": 1899, "sales": 20000, "tags": ["降噪"]},
            {"name": "华为 FreeBuds Pro 3 降噪耳机", "brand": "华为", "price": 1499, "sales": 12000, "tags": ["降噪"]},
            {"name": "小米 Buds 4 Pro 降噪耳机", "brand": "小米", "price": 899, "sales": 18000, "tags": ["降噪"]},
            {"name": "声阔 Space Q45 降噪耳机", "brand": "声阔", "price": 799, "sales": 5000, "tags": ["降噪"]},
            {"name": "漫步者 W820NB 头戴式降噪耳机", "brand": "漫步者", "price": 299, "sales": 30000, "tags": ["降噪"]},
            {"name": "森海塞尔 Momentum 4 降噪耳机", "brand": "森海塞尔", "price": 2499, "sales": 3000, "tags": ["降噪"]},
            {"name": "三星 Buds2 Pro 降噪耳机", "brand": "三星", "price": 999, "sales": 9000, "tags": ["降噪"]},
            {"name": "铁三角 ATH-S220BT 头戴式耳机", "brand": "铁三角", "price": 399, "sales": 7000, "tags": []},
            {"name": "OPPO Enco X2 降噪耳机", "brand": "OPPO", "price": 699, "sales": 8000, "tags": ["降噪"]},
            {"name": "JBL TUNE760NC 降噪耳机", "brand": "JBL", "price": 599, "sales": 6500, "tags": ["降噪"]},
        ],
        "accessory": ("耳机收纳包 防摔抗压", "配件工坊", "数码配件专营店"),
    },
    "coffee": {
        "label": "咖啡豆",
        "items": [
            {"name": "三顿半 数字咖啡 1-6号 冻干咖啡", "brand": "三顿半", "price": 189, "sales": 15000, "tags": []},
            {"name": "隅田川 挂耳咖啡 10包", "brand": "隅田川", "price": 59, "sales": 40000, "tags": []},
            {"name": "星巴克 早餐综合咖啡豆 250g", "brand": "星巴克", "price": 128, "sales": 9000, "tags": []},
            {"name": "瑞幸 挂耳咖啡 20包", "brand": "瑞幸", "price": 69, "sales": 25000, "tags": []},
            {"name": "雀巢 金牌咖啡豆 500g", "brand": "雀巢", "price": 99, "sales": 30000, "tags": []},
            {"name": "illy 中焙咖啡豆 250g", "brand": "illy", "price": 158, "sales": 6000, "tags": []},
            {"name": "Lavazza 意式浓缩咖啡豆 1kg", "brand": "Lavazza", "price": 119, "sales": 11000, "tags": []},
            {"name": "辛鹿 蓝山咖啡豆 500g", "brand": "辛鹿", "price": 88, "sales": 14000, "tags": []},
            {"name": "明谦 意式拼配咖啡豆 500g", "brand": "明谦", "price": 79, "sales": 12000, "tags": []},
            {"name": "柯林 挂耳咖啡 20包", "brand": "柯林", "price": 49, "sales": 18000, "tags": []},
            {"name": "时萃 冻干咖啡 36颗", "brand": "时萃", "price": 139, "sales": 8000, "tags": []},
            {"name": "永璞 冷萃咖啡液 10条", "brand": "永璞", "price": 109, "sales": 7000, "tags": []},
        ],
        "accessory": ("不锈钢咖啡量勺 15ml", "咖啡器具馆", "咖啡器具专营店"),
    },
    "shoe": {
        "label": "跑鞋",
        "items": [
            {"name": "Nike Pegasus 41 缓震跑鞋", "brand": "Nike", "price": 899, "sales": 12000, "tags": []},
            {"name": "Adidas Ultraboost 22 跑鞋", "brand": "Adidas", "price": 1099, "sales": 9000, "tags": []},
            {"name": "安踏 马赫4 碳板跑鞋", "brand": "安踏", "price": 399, "sales": 20000, "tags": ["碳板"]},
            {"name": "李宁 飞电4 碳板跑鞋", "brand": "李宁", "price": 899, "sales": 8000, "tags": ["碳板"]},
            {"name": "特步 160X 5.0 碳板跑鞋", "brand": "特步", "price": 799, "sales": 10000, "tags": ["碳板"]},
            {"name": "索康尼 胜利21 跑鞋", "brand": "索康尼", "price": 1299, "sales": 4000, "tags": []},
            {"name": "亚瑟士 Novablast 4 跑鞋", "brand": "亚瑟士", "price": 999, "sales": 6000, "tags": []},
            {"name": "匹克 态极5 跑鞋", "brand": "匹克", "price": 299, "sales": 25000, "tags": []},
            {"name": "361° 飞燃3 碳板跑鞋", "brand": "361°", "price": 599, "sales": 9000, "tags": ["碳板"]},
            {"name": "Hoka Clifton 9 跑鞋", "brand": "Hoka", "price": 1199, "sales": 5000, "tags": []},
            {"name": "布鲁克斯 Ghost 15 跑鞋", "brand": "布鲁克斯", "price": 899, "sales": 4500, "tags": []},
            {"name": "乔丹 飞影PB4 碳板跑鞋", "brand": "乔丹", "price": 699, "sales": 7000, "tags": ["碳板"]},
        ],
        "accessory": ("免系弹力运动鞋带", "奔跑配件", "运动配件专营店"),
    },
    "phone": {
        "label": "手机",
        "items": [
            {"name": "Apple iPhone 15 Pro 手机", "brand": "Apple", "price": 7999, "sales": 50000, "tags": []},
            {"name": "小米14 手机", "brand": "小米", "price": 3999, "sales": 40000, "tags": []},
            {"name": "华为 Mate 60 Pro 手机", "brand": "华为", "price": 6999, "sales": 35000, "tags": []},
            {"name": "OPPO Find X7 手机", "brand": "OPPO", "price": 3999, "sales": 18000, "tags": []},
            {"name": "vivo X100 手机", "brand": "vivo", "price": 4299, "sales": 20000, "tags": []},
            {"name": "荣耀 Magic6 手机", "brand": "荣耀", "price": 4399, "sales": 16000, "tags": []},
            {"name": "一加 12 手机", "brand": "一加", "price": 4299, "sales": 15000, "tags": []},
            {"name": "Redmi K70 Pro 手机", "brand": "Redmi", "price": 3299, "sales": 30000, "tags": []},
            {"name": "三星 Galaxy S24 手机", "brand": "三星", "price": 5999, "sales": 8000, "tags": []},
            {"name": "真我 GT5 Pro 手机", "brand": "真我", "price": 3499, "sales": 12000, "tags": []},
            {"name": "iQOO 12 手机", "brand": "iQOO", "price": 3999, "sales": 14000, "tags": []},
            {"name": "魅族 21 手机", "brand": "魅族", "price": 3399, "sales": 6000, "tags": []},
        ],
        "accessory": ("高清钢化膜 2片装", "配件工坊", "数码配件专营店"),
    },
}

GENERIC_BRANDS = ["云匠", "简造", "研选", "朴物", "序白", "山行", "木石", "一禾", "青川", "拾光"]
GENERIC_MODELS = ["经典款", "升级款", "Pro", "Max", "轻享版", "旗舰款", "标准版", "Plus", "青春版", "专业款"]


def _seed(*parts: str) -> int:
    text = "::".join(str(part) for part in parts)
    return int(hashlib.sha1(text.encode("utf-8")).hexdigest()[:16], 16)


def _dates() -> list[str]:
    today = date.today()
    return [(today - timedelta(days=29 - index)).isoformat() for index in range(30)]


_MARKET_CACHE: dict[str, list[float]] = {}


def _market_factors(keyword: str) -> list[float]:
    if keyword in _MARKET_CACHE:
        return _MARKET_CACHE[keyword]
    rnd = random.Random(_seed(keyword, "market"))
    factors: list[float] = []
    for index in range(30):
        value = 1.0 - 0.0032 * index + rnd.uniform(-0.004, 0.004)
        if 21 <= index <= 25:  # 第 22-26 天：促销下探
            value -= 0.018 + 0.004 * (index - 21)
        if 26 <= index <= 28:  # 第 27-29 天：进一步降价
            value -= 0.035 + 0.005 * (index - 26)
        factors.append(value)
    factors[29] = min(factors) * 0.997
    _MARKET_CACHE[keyword] = factors
    return factors


def _detect_category(keyword: str) -> str:
    text = keyword.lower()
    if "键盘" in text:
        return "keyboard"
    if "耳机" in text:
        return "headphone"
    if "咖啡" in text:
        return "coffee"
    if "跑鞋" in text or "运动鞋" in text or "鞋" in text:
        return "shoe"
    if "手机" in text:
        return "phone"
    return "generic"


def _generic_catalog(keyword: str) -> dict[str, Any]:
    rnd = random.Random(_seed(keyword, "generic"))
    band = rnd.choice([79, 99, 149, 199, 299, 399, 599, 899])
    items = []
    for index in range(10):
        brand = GENERIC_BRANDS[index % len(GENERIC_BRANDS)]
        model = GENERIC_MODELS[index % len(GENERIC_MODELS)]
        price = round(band * (0.72 + 0.055 * index) * rnd.uniform(0.94, 1.06), 0)
        items.append(
            {
                "name": f"{keyword} {brand} {model}",
                "brand": brand,
                "price": max(price, 19),
                "sales": int(rnd.uniform(900, 26000)),
                "tags": [],
            }
        )
    return {
        "label": keyword,
        "items": items,
        "accessory": (f"{keyword} 通用配件", "配件工坊", "配件专营店"),
    }


def _catalog(keyword: str) -> dict[str, Any]:
    category = _detect_category(keyword)
    if category == "generic":
        return _generic_catalog(keyword)
    return CATALOGS[category]


def _retail_price(value: float) -> float:
    if value >= 100:
        return float(int(round(value)) // 10 * 10 + 9)
    return round(value, 1)


def _list_price(price: float, rnd: random.Random) -> float:
    candidate = _retail_price(price * rnd.uniform(1.12, 1.35))
    if candidate <= price:
        candidate = round(price * 1.15, 2)
    return candidate


def _coupon(price: float, rnd: random.Random) -> float:
    if price >= 1500:
        choices = [0, 50, 100, 150, 200]
    elif price >= 500:
        choices = [0, 20, 30, 50, 80]
    elif price >= 150:
        choices = [0, 10, 20, 30]
    else:
        choices = [0, 5, 10]
    return float(rnd.choice(choices))


def _sales_text(sales: int) -> str:
    if sales >= 10000:
        return f"{sales / 10000:.1f}万+"
    return f"{sales}+"


def _shop_for(platform: str, brand: str, rnd: random.Random) -> str:
    if platform == "jd":
        return f"{brand}京东自营旗舰店" if rnd.random() < 0.72 else f"{brand}官方旗舰店"
    if platform == "taobao":
        return rnd.choice([f"{brand}官方旗舰店", f"{brand}旗舰店"])
    return rnd.choice([f"{brand}百亿补贴优选", "源头工厂店", f"{brand}官方旗舰店"])


def _product_id(keyword: str, platform: str, name: str) -> str:
    value = _seed(keyword, platform, name)
    if platform == "jd":
        return f"1000{value % 10 ** 9:09d}"
    return f"{value % 10 ** 12:012d}"


def _url_for(platform: str, product_id: str) -> str:
    if platform == "jd":
        return f"https://item.jd.com/{product_id}.html"
    if platform == "taobao":
        return f"https://item.taobao.com/item.htm?id={product_id}"
    return f"https://mobile.yangkeduo.com/goods.html?goods_id={product_id}"


def _tags_for(platform: str, item_tags: list[str]) -> list[str]:
    tags: list[str] = []
    if platform == "jd":
        tags.append("自营")
    tags.append("包邮")
    if platform == "pdd":
        tags.append("百亿补贴")
    for tag in item_tags:
        if tag not in tags:
            tags.append(tag)
    return tags


def _product_history(keyword: str, platform: str, key: str, effective_price: float) -> list[float]:
    market = _market_factors(keyword)
    rnd = random.Random(_seed(keyword, platform, key, "history"))
    walk = [1.0]
    for _ in range(29):
        walk.append(walk[-1] * (1 + rnd.uniform(-0.006, 0.006)))
    raw = [market[index] * walk[index] for index in range(30)]
    last = raw[-1]
    history = [round(effective_price * raw[index] / last, 2) for index in range(30)]
    history[-1] = round(effective_price, 2)
    return history


class MockSource(BaseSource):
    name = "mock"
    label = "确定性 Mock 数据"

    def __init__(self, delay: float = 0.0) -> None:
        self.delay = max(float(delay), 0.0)

    def _assemble(
        self,
        keyword: str,
        platform: str,
        title: str,
        shop: str,
        price: float,
        list_price: float,
        coupon: float,
        sales: int,
        rating: float,
        tags: list[str],
        history_key: str,
        product_id: str | None = None,
    ) -> tuple[dict[str, Any], dict[str, Any]]:
        effective = round(max(price - coupon, 0.01), 2)
        pid = product_id or _product_id(keyword, platform, history_key)
        history = _product_history(keyword, platform, history_key, effective)
        raw = {
            "platform": platform,
            "title": title,
            "price": f"¥{price:,.2f}",
            "list_price": f"¥{list_price:,.2f}",
            "coupon": f"¥{coupon:,.0f}" if coupon else "",
            "sales": _sales_text(sales),
            "rating": f"{rating:.1f}" if rating > 0 else "",
            "shop": shop,
            "url": _url_for(platform, pid),
            "product_id": pid,
            "tags": list(tags),
            "history": history,
            "collected_at": datetime.now().isoformat(timespec="seconds"),
        }
        info = {
            "price": price,
            "list_price": list_price,
            "coupon": coupon,
            "sales": sales,
            "rating": rating,
            "shop": shop,
            "title": title,
            "effective": effective,
        }
        return raw, info

    def fetch_platform(self, keyword: str, platform: str, limit: int) -> list[dict[str, Any]]:
        if self.delay:
            time.sleep(self.delay)

        catalog = _catalog(keyword)
        count = max(1, min(int(limit or 9), len(catalog["items"])))
        items = catalog["items"][:count]
        records: list[dict[str, Any]] = []
        infos: list[dict[str, Any]] = []
        # 每个平台固定注入约 8% 的评分缺失，确保清洗层的评分补全逻辑被真实触发。
        missing_index = _seed(keyword, platform, "missing-rating") % len(items)

        for index, item in enumerate(items):
            rnd = random.Random(_seed(keyword, platform, item["name"], "item"))
            price = _retail_price(item["price"] * PRICE_FACTORS[platform] * rnd.uniform(0.97, 1.03))
            list_price = _list_price(price, rnd)
            coupon = _coupon(price, rnd)
            sales = max(int(item["sales"] * SALES_FACTORS[platform] * rnd.uniform(0.82, 1.18)), 1)
            if index == missing_index:
                rating = 0.0
            else:
                low, high = RATING_RANGES[platform]
                rating = round(rnd.uniform(low, high), 1)
            shop = _shop_for(platform, item["brand"], rnd)
            tags = _tags_for(platform, item.get("tags", []))
            raw, info = self._assemble(
                keyword=keyword,
                platform=platform,
                title=item["name"],
                shop=shop,
                price=price,
                list_price=list_price,
                coupon=coupon,
                sales=sales,
                rating=rating,
                tags=tags,
                history_key=item["name"],
            )
            records.append(raw)
            infos.append(info)

        # 同店重复铺货：标题带【官方正品】，价格低 3%-7%，销量更低。
        dup_rnd = random.Random(_seed(keyword, platform, "duplicate"))
        base_index = dup_rnd.randrange(len(items))
        base_info = infos[base_index]
        dup_price = round(base_info["price"] * (1 - dup_rnd.uniform(0.03, 0.07)), 2)
        dup_sales = max(int(base_info["sales"] * dup_rnd.uniform(0.22, 0.5)), 1)
        dup_raw, _ = self._assemble(
            keyword=keyword,
            platform=platform,
            title=f"【官方正品】{base_info['title']}",
            shop=base_info["shop"],
            price=dup_price,
            list_price=base_info["list_price"],
            coupon=base_info["coupon"],
            sales=dup_sales,
            rating=base_info["rating"],
            tags=_tags_for(platform, []),
            history_key=f"dup::{base_info['title']}",
            product_id=_product_id(keyword, platform, "duplicate"),
        )
        records.append(dup_raw)

        # 低价配件：约为平台商品中位价的 3%，用于验证异常价格剔除。
        median = sorted(info["effective"] for info in infos)[len(infos) // 2]
        acc_name, acc_brand, acc_shop = catalog["accessory"]
        acc_rnd = random.Random(_seed(keyword, platform, "accessory"))
        acc_price = max(round(median * 0.03, 2), 1.0)
        acc_raw, _ = self._assemble(
            keyword=keyword,
            platform=platform,
            title=acc_name,
            shop=acc_shop,
            price=acc_price,
            list_price=round(acc_price * 1.6, 2),
            coupon=0.0,
            sales=int(acc_rnd.uniform(8000, 42000)),
            rating=round(acc_rnd.uniform(4.4, 4.7), 1),
            tags=["包邮"],
            history_key=f"accessory::{acc_name}",
            product_id=_product_id(keyword, platform, f"accessory::{acc_name}"),
        )
        records.append(acc_raw)
        return records
