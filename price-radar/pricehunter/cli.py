# SPDX-License-Identifier: MIT
# SPDX-FileCopyrightText: 2026 巴拿拿猫 (BananaCat) · Banana.design
"""PriceRadar 命令行入口：collect / sample / serve。"""

from __future__ import annotations

import argparse
import re
import sys
from pathlib import Path

from .exports import write_exports
from .models import PLATFORM_ORDER
from .normalize import normalize_platform
from .pipeline import PipelineError, run_pipeline
from .render import format_stage, render_result, set_color
from .server import serve

COMMANDS = {"collect", "sample", "serve"}


def _parse_platforms(text: str) -> list[str]:
    platforms: list[str] = []
    for part in re.split(r"[,，\s]+", str(text or "")):
        part = part.strip()
        if not part:
            continue
        resolved = normalize_platform(part)
        if not resolved:
            raise argparse.ArgumentTypeError(
                f"未知平台：{part}（可选 jd / taobao / pdd，或京东 / 淘宝 / 拼多多）"
            )
        if resolved not in platforms:
            platforms.append(resolved)
    if not platforms:
        raise argparse.ArgumentTypeError("至少选择一个平台")
    return platforms


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        prog="pricehunter",
        description="PriceRadar · 电商价格采集与对比工具（默认确定性 Mock 数据）",
    )
    subparsers = parser.add_subparsers(dest="command")

    collect = subparsers.add_parser("collect", help="采集并分析一个关键词")
    collect.add_argument("keyword", nargs="?", default="机械键盘", help="搜索关键词")
    collect.add_argument("--platforms", default="jd,taobao,pdd", help="平台，逗号分隔")
    collect.add_argument("--limit", type=int, default=9, help="每个平台采集条数（默认 9）")
    collect.add_argument("--top", type=int, default=12, help="终端排行榜展示条数（默认 12）")
    collect.add_argument(
        "--source",
        choices=["auto", "mock", "live", "html"],
        default="auto",
        help="数据源：auto（默认）/ mock / live / html",
    )
    collect.add_argument("--html-file", default=None, help="--source html 时的快照路径")
    collect.add_argument("--json", dest="json_path", default=None, help="导出 JSON 路径")
    collect.add_argument("--csv", dest="csv_path", default=None, help="导出 CSV 路径")
    collect.add_argument("--md", dest="md_path", default=None, help="导出 Markdown 路径")
    collect.add_argument("--no-color", action="store_true", help="禁用 ANSI 颜色")

    sample = subparsers.add_parser("sample", help="生成示例数据与报告")
    sample.add_argument("--keyword", default="机械键盘", help="示例关键词")
    sample.add_argument("--limit", type=int, default=9, help="每个平台采集条数")
    sample.add_argument("--out", default="sample", help="输出目录（默认 sample）")
    sample.add_argument("--no-color", action="store_true", help="禁用 ANSI 颜色")

    server = subparsers.add_parser("serve", help="启动本地演示服务")
    server.add_argument("--host", default="127.0.0.1")
    server.add_argument("--port", type=int, default=8787)
    server.add_argument("--no-open", action="store_true", help="不自动打开浏览器")
    server.add_argument("--limit", type=int, default=9, help="默认每平台条数")
    return parser


def _run(args: argparse.Namespace) -> dict:
    stages: list[str] = []

    def on_stage(event: dict) -> None:
        line = format_stage(event)
        if line:
            stages.append(line)

    result = run_pipeline(
        keyword=args.keyword,
        platforms=args.platforms,
        limit=args.limit,
        source=getattr(args, "source", "mock"),
        html_file=getattr(args, "html_file", None),
        delay=0.0,
        on_stage=on_stage,
    )
    setattr(args, "_stages", stages)
    return result


def _cmd_collect(args: argparse.Namespace) -> int:
    try:
        args.platforms = _parse_platforms(args.platforms)
    except argparse.ArgumentTypeError as exc:
        print(f"参数错误：{exc}", file=sys.stderr)
        return 2
    color = sys.stdout.isatty() and not args.no_color
    set_color(color)
    try:
        result = _run(args)
    except PipelineError as exc:
        print(f"采集失败：{exc}", file=sys.stderr)
        return 1

    export_paths = write_exports(
        result,
        json_path=args.json_path,
        csv_path=args.csv_path,
        md_path=args.md_path,
    )
    render_result(
        result,
        top=max(args.top, 1),
        color=color,
        export_paths=export_paths,
        stages=getattr(args, "_stages", []),
    )
    return 0


def _cmd_sample(args: argparse.Namespace) -> int:
    color = sys.stdout.isatty() and not args.no_color
    set_color(color)
    args.source = "mock"
    args.html_file = None
    args.platforms = list(PLATFORM_ORDER)
    try:
        result = _run(args)
    except PipelineError as exc:
        print(f"生成示例失败：{exc}", file=sys.stderr)
        return 1

    out_dir = Path(args.out).expanduser()
    out_dir.mkdir(parents=True, exist_ok=True)
    export_paths = write_exports(
        result,
        json_path=out_dir / "sample.json",
        csv_path=out_dir / "sample.csv",
        md_path=out_dir / "sample-report.md",
    )
    render_result(
        result,
        top=12,
        color=color,
        export_paths=export_paths,
        stages=getattr(args, "_stages", []),
    )
    print(f"  示例数据已写入：{out_dir.resolve()}")
    print("  提示：可将 sample.json 注入 web/sample-data.js 以更新离线演示。")
    return 0


def _cmd_serve(args: argparse.Namespace) -> int:
    serve(
        host=args.host,
        port=args.port,
        limit=args.limit,
        open_browser=not args.no_open,
    )
    return 0


def main(argv: list[str] | None = None) -> int:
    argv = list(sys.argv[1:] if argv is None else argv)
    if argv and argv[0] not in COMMANDS and not argv[0].startswith("-"):
        argv = ["collect"] + argv

    parser = build_parser()
    args = parser.parse_args(argv)
    if not getattr(args, "command", None):
        parser.print_help()
        return 0

    if args.command == "collect":
        return _cmd_collect(args)
    if args.command == "sample":
        return _cmd_sample(args)
    if args.command == "serve":
        return _cmd_serve(args)
    parser.print_help()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
