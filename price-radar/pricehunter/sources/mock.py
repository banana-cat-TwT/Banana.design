# SPDX-License-Identifier: MIT
# SPDX-FileCopyrightText: 2026 巴拿拿猫 (BananaCat) · Banana.design
"""示例数据源。

在没有配置平台授权接口时，用确定性模拟数据跑通「采集 → 清洗 → 分析 → 可视化」
全链路。数据不是随机噪音：同一关键词每次生成结果一致，包含同店重复铺货、
低价配件、评分缺失、优惠券、30 天价格波动等真实场景。

真实平台适配器见 gateway.py（需官方/授权 API），本模块绝不绕过反爬。
"""

from __future__ import annotations

import hashlib
import math
import random
import time
from datetime import date, timedelta

from ..models import PLATFORMS, Product
from ..normalize import parse_price, parse_rating, parse_sales
from .base import BaseSource

# 类目知识库：真实关键词命中类目时，生成可信的品牌/型号/价格带
CATALOG: dict[str, dict] = {
    "keyboard": {
        "label": "机械键盘",
        "keys": ["机械键盘", "键盘", "keyboard", "客制化"],
        "models": [
            ("CHERRY樱桃 MX 3.0S 机械键盘", ["87键", "红轴", "铝合金"], 429),
            ("罗技 K845 机械键盘", ["104键", "青轴", "阳极铝"], 299),
            ("Keychron K8 Pro 三模机械键盘", ["87键", "热插拔", "Gasket"], 499),
            ("达尔优 A87 机械键盘", ["87键", "茶轴", "PBT键帽"], 199),
            ("狼蛛 F87 Pro 机械键盘", ["87键", "三模", "Gasket"], 329),
            ("RK84 无线机械键盘", ["84键", "三模", "热插拔"], 269),
            ("珂芝 K75 机械键盘", ["75%配列", "三模", "旋钮"], 399),
            ("雷蛇 猎魂光蛛 V3 竞技版", ["87键", "光轴", "RGB"], 1099),
            ("黑峡谷 X3 机械键盘", ["87键", "有线", "PBT键帽"], 239),
            ("杜伽 K620 机械键盘", ["104键", "红轴", "全键无冲"], 159),
            ("NJ68 客制化机械键盘", ["68键", "热插拔", "铝坨坨"], 459),
            ("达尔优 A98 三模机械键盘", ["98配列", "Gasket", "热插拔"], 599),
        ],
        "accessories": ["键帽拔键器套装", "键盘清洁刷套装", "硅胶键盘腕托"],
    },
    "headphone": {
        "label": "耳机",
        "keys": ["耳机", "降噪耳机", "蓝牙耳机", "headphone"],
        "models": [
            ("索尼 WH-1000XM5 头戴式降噪耳机", ["主动降噪", "无线", "30h续航"], 1999),
            ("Apple AirPods Pro 2 降噪耳机", ["入耳式", "主动降噪", "无线充电"], 1499),
            ("漫步者 W820NB 头戴式耳机", ["主动降噪", "无线", "轻量"], 299),
            ("小米 Buds 5 真无线耳机", ["半入耳", "蓝牙5.4", "双设备"], 399),
            ("森海塞尔 HD 600 开放式耳机", ["开放式", "有线", "发烧级"], 1699),
            ("QCY H3 头戴式降噪耳机", ["主动降噪", "无线", "70h续航"], 199),
            ("倍思 Bowie30 蓝牙耳机", ["入耳式", "蓝牙5.3", "低延迟"], 129),
            ("华为 FreeBuds 6i 降噪耳机", ["主动降噪", "无线", "27h续航"], 499),
            ("JBL TUNE 770NC 头戴耳机", ["主动降噪", "无线", "70h续航"], 599),
            ("声阔 Space One 降噪耳机", ["主动降噪", "无线", "空间音频"], 799),
        ],
        "accessories": ["耳机收纳盒", "耳机硅胶套", "耳机转换线"],
    },
    "coffee": {
        "label": "咖啡",
        "keys": ["咖啡", "咖啡豆", "挂耳", "coffee"],
        "models": [
            ("三顿半 精品速溶咖啡 24颗", ["冷萃", "冻干", "0糖"], 129),
            ("雀巢 金牌冻干咖啡 100g", ["冻干", "中度烘焙", "罐装"], 89),
            ("星巴克 派克市场咖啡豆 1.13kg", ["咖啡豆", "中度烘焙", "整豆"], 259),
            ("瑞幸 挂耳咖啡 20包", ["挂耳", "中深烘", "便携"], 59),
            ("隅田川 意式浓缩咖啡液 30条", ["咖啡液", "意式", "0糖"], 79),
            ("illy 深度烘焙咖啡豆 250g", ["咖啡豆", "深度烘焙", "意式"], 68),
            ("Manner 小法棍咖啡豆 250g", ["咖啡豆", "中深烘", "新鲜烘焙"], 88),
            ("永璞 冷萃咖啡液 25条", ["冷萃", "咖啡液", "便携"], 99),
            ("柯林 挂耳咖啡 30包", ["挂耳", "中度烘焙", "口粮"], 45),
            ("Peet's 迪克森咖啡豆 340g", ["咖啡豆", "深度烘焙", "醇厚"], 118),
        ],
        "accessories": ["咖啡滤纸 100张", "咖啡搅拌勺", "陶瓷咖啡杯"],
    },
    "shoes": {
        "label": "跑鞋",
        "keys": ["跑鞋", "运动鞋", "鞋", "shoes"],
        "models": [
            ("亚瑟士 GEL-KAYANO 31 跑鞋", ["稳定支撑", "缓震", "宽楦"], 1290),
            ("耐克 Pegasus 41 跑鞋", ["缓震", "回弹", "训练"], 899),
            ("阿迪达斯 Adizero SL2 跑鞋", ["轻量", "回弹", "竞训"], 699),
            ("李宁 赤兔7 Pro 跑鞋", ["轻量", "回弹", "体测"], 399),
            ("安踏 马赫4 跑鞋", ["缓震", "耐磨", "训练"], 429),
            ("特步 160X 5.0 跑鞋", ["碳板", "竞速", "回弹"], 899),
            ("索康尼 胜利21 跑鞋", ["缓震", "舒适", "长距离"], 1099),
            ("布鲁克斯 Ghost 16 跑鞋", ["缓震", "中性", "日常"], 799),
            ("彪马 Deviate Nitro 3 跑鞋", ["碳板", "竞训", "回弹"], 999),
            ("361° 飞飚2 跑鞋", ["碳板", "竞速", "透气"], 599),
        ],
        "accessories": ["跑步鞋垫", "免系鞋带", "运动速干袜"],
    },
    "phone": {
        "label": "手机",
        "keys": ["手机", "旗舰手机", "phone"],
        "models": [
            ("iPhone 17 128GB", ["A19芯片", "双摄", "5G"], 5999),
            ("小米 17 Pro 12+256GB", ["骁龙旗舰", "徕卡影像", "5G"], 5299),
            ("华为 Mate 80 12+512GB", ["麒麟芯片", "卫星通信", "5G"], 6499),
            ("OPPO Find X9 16+512GB", ["天玑旗舰", "哈苏影像", "5G"], 4999),
            ("vivo X300 Pro 16+512GB", ["蔡司影像", "蓝晶芯片", "5G"], 5499),
            ("荣耀 Magic8 Pro 12+512GB", ["AI影像", "青海湖电池", "5G"], 5699),
            ("红米 K90 Pro 16+512GB", ["骁龙旗舰", "2K屏", "5G"], 3599),
            ("一加 15 16+512GB", ["骁龙旗舰", "165Hz", "5G"], 4599),
            ("真我 GT8 Pro 16+512GB", ["骁龙旗舰", "潜望长焦", "5G"], 3899),
            ("iQOO 15 16+512GB", ["骁龙旗舰", "电竞芯片", "5G"], 4199),
        ],
        "accessories": ["手机壳", "钢化膜", "Type-C 数据线"],
    },
}

GENERIC_BRANDS = ["本来", "山系", "云感", "星野", "拾光", "野趣", "小满", "原野", "浅夏", "日常"]
GENERIC_SPECS = ["标准款", "升级款", "Pro 旗舰款", "2026新款", "家庭装", "轻量版", "礼盒装"]

SHOP_POOLS = {
    "jd": ["{brand}京东自营旗舰店", "{brand}官方旗舰店", "品质优选专营店", "品牌直营店"],
    "taobao": ["{brand}官方旗舰店", "好物集合店", "工厂直销店", "生活优选馆"],
    "pdd": ["{brand}官方旗舰店", "百亿补贴优选", "源头工厂店", "拼单好价店"],
}

PLATFORM_PRICE_FACTOR = {"jd": 1.06, "taobao": 1.0, "pdd": 0.87}
PLATFORM_SALES_FACTOR = {"jd": 1.2, "taobao": 1.0, "pdd": 1.65}
PLATFORM_RATING_RANGE = {"jd": (4.72, 4.96), "taobao": (4.55, 4.90), "pdd": (4.42, 4.86)}
PLATFORM_TAG = {"jd": "自营", "taobao": "包邮", "pdd": "百亿补贴"}


def _rng(seed_text: str) -> random.Random:
    digest = hashlib.sha1(seed_text.encode("utf-8")).hexdigest()
    return random.Random(int(digest[:16], 16))


def pick_category(keyword: str) -> dict:
    lowered = keyword.lower()
    for cat in CATALOG.values():
        if any(key.lower() in lowered for key in cat["keys"]):
            return cat
    return _generic_category(keyword)


def _generic_category(keyword: str) -> dict:
    rng = _rng(f"cat|{keyword}")
    base = 39 + rng.randint(0, 420)
    models = []
    for i in range(10):
        brand = GENERIC_BRANDS[(i + rng.randint(0, 4)) % len(GENERIC_BRANDS)]
        spec = GENERIC_SPECS[(i * 3 + rng.randint(0, 2)) % len(GENERIC_SPECS)]
        price = base * (0.62 + i * 0.11) * rng.uniform(0.9, 1.12)
        models.append((f"{brand} {keyword} {spec}", [spec, "官方标配", "现货速发"], round(price, 2)))
    return {
        "label": keyword,
        "keys": [keyword],
        "models": models,
        "accessories": [f"{keyword}清洁套装", f"{keyword}收纳袋", f"{keyword}配件包"],
    }


def market_factor(keyword: str, days: int = 30) -> list[float]:
    """确定性的 30 天市场系数，模拟促销节奏与日常波动。"""
    rng = _rng(f"market|{keyword}|{days}")
    phase = rng.uniform(0, math.tau)
    factor: list[float] = []
    for day in range(days):
        value = 1 + 0.04 * math.sin(math.tau * day / days * 1.4 + phase)
        value -= 0.032 * (day / days)  # 月内缓慢下探，让“当前是否低位”有讨论价值
        value += rng.gauss(0, 0.012)
        if 22 <= day <= 26:
            value -= 0.055  # 大促预热
        if day >= 27:
            value -= 0.045 * (day - 26)  # 大促后价格继续下探，演示“当前处于低位”
        factor.append(value)
    return factor


def _money_text(value: float) -> str:
    return f"¥{value:,.2f}"


def _sales_text(value: int) -> str:
    return f"{value / 10000:.1f}万+" if value >= 10000 else f"{value}+"


def _product_id(platform: str, seed: str) -> str:
    return hashlib.md5(seed.encode("utf-8")).hexdigest()[:10]


def _build_history(current_effective: float, factor: list[float], rng: random.Random) -> list[float]:
    last = factor[-1]
    noise = [1 + rng.gauss(0, 0.008) for _ in factor]
    history = [max(1.0, round(current_effective * factor[i] / last * noise[i], 2)) for i in range(len(factor))]
    history[-1] = round(current_effective, 2)
    return history


def _shops(platform: str, brand: str) -> list[str]:
    return [item.format(brand=brand) for item in SHOP_POOLS[platform]]


class MockSource(BaseSource):
    name = "mock"
    description = "确定性模拟数据（演示 / 离线可用，覆盖重复铺货、配件、缺失评分等脏数据）"

    def __init__(self, delay: float = 0.0):
        self.delay = max(delay, 0.0)

    def fetch(self, keyword: str, platform: str, limit: int = 9) -> list[Product]:
        if platform not in PLATFORMS:
            raise ValueError(f"不支持的平台: {platform}")
        if self.delay:
            time.sleep(self.delay * (0.8 + _rng(f"{keyword}{platform}").random() * 0.5))

        category = pick_category(keyword)
        models = category["models"]
        rng = _rng(f"items|{platform}|{keyword}")
        factor = market_factor(keyword)
        today = date.today()
        collected_at = time.strftime("%Y-%m-%d %H:%M:%S")

        count = min(max(limit, 1), len(models))
        selected = models[:count]
        products: list[Product] = []

        for index, (model_name, specs, base_price) in enumerate(selected):
            item_rng = _rng(f"{platform}|{model_name}|{keyword}")
            brand = model_name.split(" ")[0]
            price = base_price * PLATFORM_PRICE_FACTOR[platform] * item_rng.uniform(0.92, 1.12)
            price = math.floor(price) + (0.9 if item_rng.random() < 0.3 else 0.0)
            list_price = round(price * item_rng.uniform(1.16, 1.45), 2)
            coupon = 0.0
            if item_rng.random() < 0.55:
                coupon = item_rng.choice([5, 10, 20, 30, 50, 80])
                coupon = round(min(coupon, price * 0.28), 2)
            effective = round(max(price - coupon, 1.0), 2)

            sales = int(10 ** item_rng.uniform(2.3, 5.05))
            sales = int(sales * PLATFORM_SALES_FACTOR[platform] * (1 + (1.0 / max(price, 1)) * 60))
            sales = min(sales, 300000)
            low, high = PLATFORM_RATING_RANGE[platform]
            rating = round(item_rng.uniform(low, high), 1)
            if item_rng.random() < 0.08:
                rating = 0.0  # 缺失评分，交给清洗层回填

            shop = item_rng.choice(_shops(platform, brand))
            pid = _product_id(platform, f"{model_name}|{shop}|{index}")
            title = f"{model_name} {' '.join(specs)}"
            tags = [PLATFORM_TAG[platform]]
            for spec in ["三模", "热插拔", "降噪", "碳板", "Gasket"]:
                if spec in title and spec not in tags:
                    tags.append(spec)

            raw = {
                "title": title,
                "price": _money_text(price),
                "original_price": _money_text(list_price),
                "coupon": f"{coupon:g}元券" if coupon else "",
                "sales": _sales_text(sales),
                "rating": f"{rating:.1f}" if rating else "",
                "shop": shop,
                "sku_id": pid,
            }
            history = _build_history(effective, factor, _rng(f"hist|{platform}|{pid}"))

            products.append(
                Product(
                    platform=platform,
                    title=title,
                    price=parse_price(raw["price"]),
                    list_price=parse_price(raw["original_price"]),
                    coupon=coupon,
                    sales=parse_sales(raw["sales"]),
                    rating=parse_rating(raw["rating"]) if raw["rating"] else 0.0,
                    shop=shop,
                    url=self._url(platform, pid),
                    product_id=pid,
                    tags=tags,
                    history=history,
                    collected_at=collected_at,
                    raw=raw,
                )
            )

        # 同店重复铺货：标题加促销前缀、价格更低，用于演示去重合并
        if products:
            target = products[min(len(products) - 1, max(1, len(products) // 2))]
            clone_rng = _rng(f"dup|{platform}|{keyword}")
            clone_price = round(target.price * clone_rng.uniform(0.93, 0.97), 2)
            clone_title = f"【官方正品】{target.title}"
            clone_id = _product_id(platform, f"dup|{target.product_id}|{target.title}")
            clone = Product(
                platform=platform,
                title=clone_title,
                price=clone_price,
                list_price=target.list_price,
                coupon=target.coupon,
                sales=max(1, int(target.sales * 0.35)),
                rating=target.rating,
                shop=target.shop,
                url=self._url(platform, clone_id),
                product_id=clone_id,
                tags=list(target.tags),
                history=_build_history(
                    round(max(clone_price - target.coupon, 1.0), 2),
                    factor,
                    _rng(f"hist|dup|{clone_id}"),
                ),
                collected_at=collected_at,
                raw={
                    "title": clone_title,
                    "price": _money_text(clone_price),
                    "original_price": _money_text(target.list_price or clone_price),
                    "coupon": f"{target.coupon:g}元券" if target.coupon else "",
                    "sales": _sales_text(max(1, int(target.sales * 0.35))),
                    "rating": f"{target.rating:.1f}" if target.rating else "",
                    "shop": target.shop,
                    "sku_id": clone_id,
                },
            )
            products.append(clone)

        # 低价配件：拉低关键词搜索结果的“假最低价”，清洗阶段按价格带剔除
        median_base = sorted(m[2] for m in models)[len(models) // 2]
        for idx, acc_name in enumerate(category["accessories"][:1]):
            acc_rng = _rng(f"acc|{platform}|{keyword}|{idx}")
            acc_price = max(2.9, round(median_base * 0.03, 1))
            acc_id = _product_id(platform, f"acc|{acc_name}|{platform}")
            acc_sales = acc_rng.randint(200, 8000)
            acc = Product(
                platform=platform,
                title=f"{acc_name} 通用款",
                price=acc_price,
                list_price=round(acc_price * 2.2, 2),
                coupon=0.0,
                sales=acc_sales,
                rating=round(acc_rng.uniform(4.2, 4.8), 1),
                shop=acc_rng.choice(_shops(platform, "优选")),
                url=self._url(platform, acc_id),
                product_id=acc_id,
                tags=["配件"],
                history=_build_history(acc_price, factor, _rng(f"hist|acc|{acc_id}")),
                collected_at=collected_at,
                raw={
                    "title": f"{acc_name} 通用款",
                    "price": _money_text(acc_price),
                    "original_price": _money_text(round(acc_price * 2.2, 2)),
                    "coupon": "",
                    "sales": _sales_text(acc_sales),
                    "rating": f"{round(acc_rng.uniform(4.2, 4.8), 1):.1f}",
                    "shop": "",
                    "sku_id": acc_id,
                },
            )
            acc.raw["shop"] = acc.shop
            products.append(acc)

        return products

    @staticmethod
    def _url(platform: str, pid: str) -> str:
        if platform == "jd":
            return f"https://item.jd.com/{pid}.html"
        if platform == "taobao":
            return f"https://item.taobao.com/item.htm?id={pid}"
        return f"https://mobile.yangkeduo.com/goods.html?goods_id={pid}"
