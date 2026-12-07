# SPDX-License-Identifier: MIT
# SPDX-FileCopyrightText: 2026 巴拿拿猫 (BananaCat) · Banana.design
"""导出：JSON / CSV / Markdown，方便二次分析与归档。"""

from __future__ import annotations

import csv
import json
from pathlib import Path

from .normalize import human_price, human_sales


def export_json(result: dict, path: str) -> Path:
    target = Path(path)
    target.parent.mkdir(parents=True, exist_ok=True)
    target.write_text(json.dumps(result, ensure_ascii=False, indent=2), encoding="utf-8")
    return target


def export_csv(result: dict, path: str) -> Path:
    target = Path(path)
    target.parent.mkdir(parents=True, exist_ok=True)
    headers = ["排名", "平台", "商品", "到手价", "标价", "优惠券", "月销量", "店铺评分",
               "店铺", "标记", "性价比分", "链接"]
    with target.open("w", encoding="utf-8-sig", newline="") as handle:
        writer = csv.writer(handle)
        writer.writerow(headers)
        for index, product in enumerate(result["products"], start=1):
            writer.writerow([
                index,
                product["platform_name"],
                product["title"],
                product["effective_price"],
                product["price"],
                product["coupon"],
                product["sales"],
                product["rating"],
                product["shop"],
                " / ".join(product["badges"]),
                product["score"],
                product["url"],
            ])
    return target


def export_markdown(result: dict, path: str) -> Path:
    target = Path(path)
    target.parent.mkdir(parents=True, exist_ok=True)
    meta = result["meta"]
    summary = result["summary"]
    trend = result["trend"]
    lines = [
        f"# {meta['keyword']} · 电商比价报告",
        "",
        f"> 采集时间：{meta['generated_at']} ｜ 平台：{' / '.join(meta['platform_names'].values())} ｜ 数据源：{meta['source']}",
        "",
        "## 数据概览",
        "",
        f"- 采集 {summary['raw_count']} 件，清洗后 {summary['clean_count']} 件（合并重复 {summary['duplicate_removed']}，剔除异常 {summary['outlier_removed']}）",
        f"- 到手价 {human_price(summary['min_price'])} ~ {human_price(summary['max_price'])}，中位价 {human_price(summary['median_price'])}",
        f"- 平均店铺评分 {summary['avg_rating']:.2f}，月销合计 {human_sales(summary['total_sales'])}",
        "",
        result["narrative"],
        "",
        "## 平台对比",
        "",
        "| 平台 | 在售 | 最低价 | 均价 | 店铺均分 | 月销合计 |",
        "| --- | ---: | ---: | ---: | ---: | ---: |",
    ]
    for entry in result["comparison"]["platforms"]:
        lines.append(
            f"| {entry['name']} | {entry['count']} | {human_price(entry['min_price'])} | "
            f"{human_price(entry['avg_price'])} | {entry['avg_rating']:.2f} | {human_sales(entry['total_sales'])} |"
        )
    lines += ["", "## 价格排行（按到手价升序）", "",
              "| # | 平台 | 商品 | 到手价 | 月销 | 评分 | 标记 |",
              "| ---: | --- | --- | ---: | ---: | ---: | --- |"]
    for index, product in enumerate(result["products"], start=1):
        lines.append(
            f"| {index} | {product['platform_name']} | [{product['title']}]({product['url']}) | "
            f"{human_price(product['effective_price'])} | {human_sales(product['sales'])} | "
            f"{product['rating']:.1f} | {' / '.join(product['badges']) or '-'} |"
        )
    lines += ["", "## 性价比推荐", ""]
    for item in result["recommendations"]:
        product = item["product"]
        lines.append(f"### {item['label']} · {product['title']}")
        lines.append("")
        lines.append(f"- 到手价：{human_price(product['effective_price'])}（{product['platform_name']} · {product['shop']}）")
        lines.append(f"- 综合评价：{item['score']:.0f}/100")
        for reason in item["reasons"]:
            lines.append(f"- {reason}")
        lines.append(f"- 链接：{product['url']}")
        lines.append("")
    if trend.get("available"):
        lines += [
            "## 30 天价格趋势",
            "",
            f"- 当前市场最低价 {human_price(trend['current'])}，30 天 {trend['changes']['30d']:+.1f}%，"
            f"7 天 {trend['changes']['7d']:+.1f}%",
            f"- 区间 {human_price(trend['lowest']['price'])} ~ {human_price(trend['highest']['price'])}，"
            f"当前处于 {trend['position_pct']}% 分位",
            "",
        ]
    lines += [
        "## 清洗记录",
        "",
        "| 处理 | 平台 | 商品 | 价格 | 原因 |",
        "| --- | --- | --- | ---: | --- |",
    ]
    for item in result["removed"]:
        action = "合并" if item["action"] == "merged" else "剔除"
        lines.append(
            f"| {action} | {item['platform_name']} | {item['title']} | "
            f"{human_price(item['price'])} | {item['reason']} |"
        )
    lines += ["", "---", "", "由 PriceRadar 生成 · © 2026 巴拿拿猫 (BananaCat) · Banana.design · MIT"]
    target.write_text("\n".join(lines), encoding="utf-8")
    return target
