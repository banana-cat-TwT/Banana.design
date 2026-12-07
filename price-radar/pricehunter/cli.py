# SPDX-License-Identifier: MIT
# SPDX-FileCopyrightText: 2026 巴拿拿猫 (BananaCat) · Banana.design
"""命令行入口：python -m pricehunter collect "关键词" / serve"""

from __future__ import annotations

import argparse
import sys
from pathlib import Path

from . import __version__
from .exports import export_csv, export_json, export_markdown
from .models import PLATFORMS
from .normalize import human_price
from .pipeline import CollectionError, build_source, run
from .render import (
    GREEN,
    RED,
    YELLOW,
    banner,
    make_style,
    render,
    render_header,
)

PLATFORM_ALIASES = {
    "jd": "jd", "京东": "jd",
    "tb": "taobao", "taobao": "taobao", "淘宝": "taobao", "天猫": "taobao",
    "pdd": "pdd", "拼多多": "pdd",
}


def parse_platforms(value: str) -> list[str]:
    codes: list[str] = []
    for token in value.replace("，", ",").split(","):
        key = token.strip().lower()
        if not key:
            continue
        code = PLATFORM_ALIASES.get(key)
        if not code:
            raise argparse.ArgumentTypeError(f"未知平台: {token}（可选 jd/taobao/pdd）")
        if code not in codes:
            codes.append(code)
    if not codes:
        raise argparse.ArgumentTypeError("至少选择一个平台")
    return codes


def _printer(style):
    def on_event(event: dict) -> None:
        if event.get("type") != "stage":
            return
        status = event.get("status")
        message = event.get("message", "")
        if status == "running":
            print("  " + style("→", YELLOW) + " " + style(message, "\033[2m"))
        elif status == "done":
            elapsed = event.get("elapsed_ms")
            suffix = style(f"  {elapsed}ms", "\033[2m") if elapsed else ""
            print("  " + style("✓", GREEN) + " " + message + suffix)
        elif status == "error":
            print("  " + style("!", RED) + " " + style(message, RED))

    return on_event


def _export(result: dict, args, style) -> None:
    if args.json:
        path = export_json(result, args.json)
        print("  " + style("JSON", GREEN) + f"  {path}")
    if args.csv:
        path = export_csv(result, args.csv)
        print("  " + style("CSV ", GREEN) + f"  {path}")
    if args.md:
        path = export_markdown(result, args.md)
        print("  " + style("MD  ", GREEN) + f"  {path}")


def cmd_collect(args) -> int:
    style = make_style(args.no_color)
    print(banner(style))
    try:
        source = build_source(args.source, getattr(args, "html_file", None), args.delay)
    except CollectionError as exc:
        print(style(f"错误：{exc}", RED))
        return 2

    try:
        result = run(
            keyword=args.keyword,
            platforms=args.platforms,
            limit=args.limit,
            source=source,
            source_name=args.source,
            on_event=_printer(style),
        )
    except CollectionError as exc:
        print(style(f"采集失败：{exc}", RED))
        return 1

    print()
    print(render_header(result, style))
    print()
    print(render(result, style, top=args.top))
    if result["meta"].get("errors"):
        print()
        for error in result["meta"]["errors"]:
            print(style(f"  ⚠ {error['name']}：{error['message']}", YELLOW))
    if args.json or args.csv or args.md:
        print()
        print(style("  导出", "\033[2m"))
        _export(result, args, style)
    print()
    print(style("  © 2026 巴拿拿猫 (BananaCat) · Banana.design · MIT", "\033[2m"))
    return 0


def cmd_sample(args) -> int:
    style = make_style(args.no_color)
    out_dir = Path(args.out)
    result = run(
        keyword=args.keyword,
        platforms=["jd", "taobao", "pdd"],
        limit=args.limit,
        source=build_source("mock"),
        source_name="mock",
    )
    export_json(result, str(out_dir / "sample.json"))
    export_csv(result, str(out_dir / "sample.csv"))
    export_markdown(result, str(out_dir / "sample-report.md"))
    print(style(f"已生成示例：{out_dir}/sample.json · sample.csv · sample-report.md", GREEN))
    print(style(f"关键词 {result['meta']['keyword']} · 清洗后 {result['summary']['clean_count']} 件 · "
                f"最低 {human_price(result['summary']['min_price'])}", "\033[2m"))
    return 0


def cmd_serve(args) -> int:
    from .server import serve

    return serve(host=args.host, port=args.port, open_browser=not args.no_open, limit=args.limit)


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="pricehunter",
        description="PriceRadar · 电商商品价格采集与横向比价工具",
        formatter_class=argparse.RawDescriptionHelpFormatter,
        epilog=(
            "示例:\n"
            "  python3 -m pricehunter collect \"机械键盘\"\n"
            "  python3 -m pricehunter collect \"降噪耳机\" --platforms jd,taobao --top 8 --csv out.csv\n"
            "  python3 -m pricehunter serve --port 8787\n"
            "  python3 -m pricehunter sample --out sample\n"
        ),
    )
    parser.add_argument("--version", action="version", version=f"PriceRadar {__version__}")
    sub = parser.add_subparsers(dest="command")

    collect = sub.add_parser("collect", help="采集并输出比价结果")
    collect.add_argument("keyword", help="搜索关键词，如：机械键盘")
    collect.add_argument("--platforms", type=parse_platforms, default=["jd", "taobao", "pdd"],
                         help="平台列表，逗号分隔（jd,taobao,pdd）")
    collect.add_argument("--limit", type=int, default=9, help="每个平台采集条数，默认 9")
    collect.add_argument("--top", type=int, default=12, help="终端表格展示条数，默认 12")
    collect.add_argument("--source", choices=["auto", "mock", "live", "html"], default="auto",
                         help="数据源：auto 默认；mock 示例；live 授权 API；html 本地快照")
    collect.add_argument("--html-file", help="--source html 时的本地 HTML 快照路径")
    collect.add_argument("--delay", type=float, default=0.0, help="模拟采集延时（秒），默认 0")
    collect.add_argument("--json", metavar="PATH", help="导出完整 JSON")
    collect.add_argument("--csv", metavar="PATH", help="导出商品明细 CSV")
    collect.add_argument("--md", metavar="PATH", help="导出 Markdown 报告")
    collect.add_argument("--no-color", action="store_true", help="关闭终端颜色")

    sample = sub.add_parser("sample", help="生成示例数据与结果（JSON/CSV/Markdown）")
    sample.add_argument("--keyword", default="机械键盘")
    sample.add_argument("--limit", type=int, default=9)
    sample.add_argument("--out", default="sample")
    sample.add_argument("--no-color", action="store_true")

    server = sub.add_parser("serve", help="启动可视化演示网页与本地 API")
    server.add_argument("--host", default="127.0.0.1")
    server.add_argument("--port", type=int, default=8787)
    server.add_argument("--limit", type=int, default=9, help="每个平台采集条数")
    server.add_argument("--no-open", action="store_true", help="不自动打开浏览器")
    return parser


def main(argv: list[str] | None = None) -> int:
    argv = list(sys.argv[1:] if argv is None else argv)
    known = {"collect", "sample", "serve"}
    if argv and not argv[0].startswith("-") and argv[0] not in known:
        argv.insert(0, "collect")
    parser = build_parser()
    args = parser.parse_args(argv)
    if not args.command:
        parser.print_help()
        return 0
    if args.command == "collect":
        return cmd_collect(args)
    if args.command == "sample":
        return cmd_sample(args)
    return cmd_serve(args)


if __name__ == "__main__":
    raise SystemExit(main())
