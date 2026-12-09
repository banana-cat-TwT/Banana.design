# SPDX-License-Identifier: MIT
# SPDX-FileCopyrightText: 2026 巴拿拿猫 (BananaCat) · Banana.design
"""命令行入口：collect / sample，兼容省略子命令的写法。"""

from __future__ import annotations

import argparse
import os
import sys
from typing import Any, Sequence

from .exports import export_csv, export_json, export_markdown
from .models import PLATFORM_ORDER, VERSION, resolve_platforms
from .pipeline import run_collect
from .render import Style, render_banner, render_report
from .sources import SourceError

SNAPSHOT_HTML = """<!DOCTYPE html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <!-- SPDX-License-Identifier: MIT -->
  <!-- SPDX-FileCopyrightText: 2026 巴拿拿猫 (BananaCat) · Banana.design -->
  <title>京东快照 · 机械键盘（JSON-LD 演示）</title>
  <script type="application/ld+json">
  {
    "@context": "https://schema.org",
    "@type": "ItemList",
    "name": "京东机械键盘离线快照",
    "itemListElement": [
      {
        "@type": "ListItem",
        "position": 1,
        "item": {
          "@type": "Product",
          "platform": "jd",
          "name": "罗技 G713 机械键盘",
          "sku": "100012345678",
          "brand": {"@type": "Brand", "name": "罗技"},
          "keywords": "机械键盘,罗技,热插拔",
          "offers": {
            "@type": "Offer",
            "price": "899.00",
            "priceCurrency": "CNY",
            "url": "https://item.jd.com/100012345678.html",
            "seller": "罗技京东自营旗舰店"
          },
          "aggregateRating": {
            "@type": "AggregateRating",
            "ratingValue": "4.85",
            "reviewCount": "12876"
          }
        }
      },
      {
        "@type": "ListItem",
        "position": 2,
        "item": {
          "@type": "Product",
          "platform": "jd",
          "name": "雷蛇 黑寡妇蜘蛛V4 机械键盘",
          "sku": "100087654321",
          "brand": {"@type": "Brand", "name": "雷蛇"},
          "keywords": "机械键盘,雷蛇,RGB",
          "offers": {
            "@type": "Offer",
            "price": "1,099.00",
            "priceCurrency": "CNY",
            "url": "https://item.jd.com/100087654321.html",
            "seller": "雷蛇京东自营旗舰店"
          },
          "aggregateRating": {
            "@type": "AggregateRating",
            "ratingValue": "4.78",
            "reviewCount": "6432"
          }
        }
      },
      {
        "@type": "ListItem",
        "position": 3,
        "item": {
          "@type": "Product",
          "platform": "jd",
          "name": "杜伽 K320 机械键盘",
          "sku": "100023456789",
          "brand": {"@type": "Brand", "name": "杜伽"},
          "keywords": "机械键盘,杜伽,87键",
          "offers": {
            "@type": "Offer",
            "price": "459.00",
            "priceCurrency": "CNY",
            "url": "https://item.jd.com/100023456789.html",
            "seller": "杜伽京东自营旗舰店"
          }
        }
      }
    ]
  }
  </script>
</head>
<body>
  <h1>京东机械键盘离线快照</h1>
  <p>该文件用于演示 html 采集源：解析 application/ld+json 中的 Product 节点，其中第 3 个商品缺少评分。</p>
</body>
</html>
"""


def _build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="pricehunter",
        description="PriceRadar 全网比价雷达 · 京东/淘宝/拼多多价格采集与对比（默认确定性模拟数据）",
    )
    subparsers = parser.add_subparsers(dest="command")

    collect = subparsers.add_parser("collect", help="采集并比价一个关键词")
    collect.add_argument("keyword", help="商品关键词，例如 机械键盘")
    collect.add_argument(
        "--platforms",
        default="jd,taobao,pdd",
        help="平台列表，逗号分隔（jd,taobao,pdd 或 京东,淘宝,拼多多）",
    )
    collect.add_argument("--limit", type=int, default=9, help="每平台目录型号数量（默认 9）")
    collect.add_argument("--top", type=int, default=12, help="终端排行展示数量（默认 12）")
    collect.add_argument(
        "--source",
        choices=["auto", "mock", "live", "html"],
        default="auto",
        help="数据源：auto 默认 mock，检测到授权 API 环境变量时使用 live",
    )
    collect.add_argument("--html-file", dest="html_file", help="html 来源的本地快照路径")
    collect.add_argument("--json", dest="json_path", help="导出 JSON 路径")
    collect.add_argument("--csv", dest="csv_path", help="导出 CSV 路径（utf-8-sig）")
    collect.add_argument("--md", dest="md_path", help="导出 Markdown 路径")
    collect.add_argument("--no-color", action="store_true", help="禁用 ANSI 颜色")

    sample = subparsers.add_parser("sample", help="生成演示样例与 HTML 快照")
    sample.add_argument("--keyword", default="机械键盘", help="样例关键词（默认 机械键盘）")
    sample.add_argument("--limit", type=int, default=9, help="每平台目录型号数量（默认 9）")
    sample.add_argument("--out", default="sample", help="输出目录（默认 sample）")
    sample.add_argument("--no-color", action="store_true", help="禁用 ANSI 颜色")

    return parser


def _make_progress(color: bool):
    style = Style(color)
    labels = {"fetch": "采集", "normalize": "归一化", "clean": "清洗", "analyze": "分析"}

    def progress(stage: str, message: str) -> None:
        label = labels.get(stage, stage)
        prefix = style.paint("▸", "36")
        print(f"  {prefix} [{label}] {message}")

    return progress


def _export_result(result: dict[str, Any], *, json_path: str | None, csv_path: str | None, md_path: str | None) -> list[str]:
    written: list[str] = []
    if json_path:
        written.append(export_json(result, json_path))
    if csv_path:
        written.append(export_csv(result, csv_path))
    if md_path:
        written.append(export_markdown(result, md_path))
    return written


def _run_collect(args: argparse.Namespace) -> int:
    color = sys.stdout.isatty() and not args.no_color
    try:
        platforms = resolve_platforms(args.platforms)
        if args.limit < 1:
            raise ValueError("--limit 必须大于等于 1。")
        if args.top < 1:
            raise ValueError("--top 必须大于等于 1。")
        print(render_banner({"source": args.source, "version": VERSION}, color))
        result = run_collect(
            keyword=args.keyword,
            platforms=platforms,
            limit=args.limit,
            source=args.source,
            html_file=args.html_file,
            progress=_make_progress(color),
        )
        print("")
        print(render_report(result, top=args.top, color=color, include_banner=False))
        written = _export_result(
            result, json_path=args.json_path, csv_path=args.csv_path, md_path=args.md_path
        )
        if written:
            print("")
            for path in written:
                print(f"  ✓ 已导出 {path}")
        return 0
    except (SourceError, ValueError, OSError) as exc:
        print(f"\n[错误] {exc}", file=sys.stderr)
        return 2


def _write_snapshot(path: str) -> str:
    parent = os.path.dirname(os.path.abspath(path))
    if parent:
        os.makedirs(parent, exist_ok=True)
    with open(path, "w", encoding="utf-8") as handle:
        handle.write(SNAPSHOT_HTML)
    return path


def _run_sample(args: argparse.Namespace) -> int:
    color = sys.stdout.isatty() and not args.no_color
    try:
        if args.limit < 1:
            raise ValueError("--limit 必须大于等于 1。")
        out_dir = args.out
        os.makedirs(out_dir, exist_ok=True)
        print(render_banner({"source": "mock", "version": VERSION}, color))
        result = run_collect(
            keyword=args.keyword,
            platforms=list(PLATFORM_ORDER),
            limit=args.limit,
            source="mock",
            progress=_make_progress(color),
        )
        print("")
        print(render_report(result, top=12, color=color, include_banner=False))
        written = [
            export_json(result, os.path.join(out_dir, "report.json")),
            export_csv(result, os.path.join(out_dir, "report.csv")),
            export_markdown(result, os.path.join(out_dir, "report.md")),
            _write_snapshot(os.path.join(out_dir, "jd-snapshot.html")),
        ]
        print("")
        for path in written:
            print(f"  ✓ 已生成 {path}")
        return 0
    except (SourceError, ValueError, OSError) as exc:
        print(f"\n[错误] {exc}", file=sys.stderr)
        return 2


def main(argv: Sequence[str] | None = None) -> int:
    raw = list(sys.argv[1:] if argv is None else argv)
    parser = _build_parser()
    if not raw:
        parser.print_help()
        return 2
    if raw[0] not in ("collect", "sample", "-h", "--help"):
        raw = ["collect"] + raw
    try:
        args = parser.parse_args(raw)
    except SystemExit as exc:
        return int(exc.code or 0)
    if args.command == "sample":
        return _run_sample(args)
    if args.command == "collect":
        return _run_collect(args)
    parser.print_help()
    return 2


if __name__ == "__main__":
    raise SystemExit(main())
