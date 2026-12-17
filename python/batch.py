# SPDX-License-Identifier: MIT
"""Agent adapter. Only CLI arguments may select files. JSON supplies layout and strings."""
import argparse
import json
from pathlib import Path
import sys

import freetype as ft
from mosaic_lens import alphabet_arguments, arguments, run

SCALARS = {"size", "weight", "face_index", "block", "row", "rows", "x", "baseline",
           "advance", "count", "margin", "fg", "bg", "gamma", "radius"}
PAIRS = {"reference", "origin", "offset"}


def line_args(params):
    args = []
    for key, val in params.items():
        option = "--" + key.replace("_", "-")
        if key in SCALARS and type(val) in (float, int):
            args += [option, str(val)]
        elif (key in PAIRS and isinstance(val, list) and len(val) == 2
              and all(type(x) in (float, int) for x in val)):
            args += [option, *map(str, val)]
        elif key == "compare" and isinstance(val, list) and all(isinstance(x, str) for x in val):
            args.extend("--compare=" + text for text in val)
        else:
            raise ValueError(f"未知布局字段或类型错误 {key!r}")
    return args


def main():
    parser = argparse.ArgumentParser(description=__doc__,
                                     epilog="每种字体的 variants 仅列出各字位首个候选的简繁对应关系，不参与评分。")
    parser.add_argument("image", type=Path)
    parser.add_argument("layout", help="JSON 路径，- 代表标准输入")
    parser.add_argument("--font", action="append", type=Path, required=True)
    parser.add_argument("--cache", type=Path)
    parser.add_argument("--top", type=int, default=6)
    alphabet_arguments(parser)
    parser.add_argument("--evidence", action="store_true")
    parser.add_argument("--ties", action="store_true")
    a = parser.parse_args()
    try:
        data = json.loads(sys.stdin.read() if a.layout == "-" else
                          Path(a.layout).read_text(encoding="utf-8-sig"))
        if not isinstance(data, dict) or set(data) - {"defaults", "lines"}:
            raise ValueError("布局只能包含 defaults 和 lines")
        shared, lines = data.get("defaults", {}), data.get("lines")
        if not isinstance(shared, dict) or not isinstance(lines, list) or not lines:
            raise ValueError("需要 defaults 对象及非空 lines 数组")
        cli = arguments()
        common = [str(a.image.resolve()), "--font", str(a.font[0].resolve()),
                  "--compact", "--top", str(a.top)]
        for path in a.font[1:]:
            common += ["--also-font", str(path.resolve())]
        if a.cache:
            common += ["--cache", str(a.cache.resolve())]
        if a.charset:
            common += ["--charset", str(a.charset.resolve())]
        if a.alphabet:
            common += ["--alphabet", a.alphabet]
        if a.extra:
            common.append("--extra=" + a.extra)
        common += ["--"+key for key in ["extended", "evidence", "ties"] if getattr(a,key)]
        # Validate every row before starting any computation.
        tasks = []
        for line in lines:
            if not isinstance(line, dict):
                raise ValueError("每一行需要一个布局对象")
            tasks.append(cli.parse_args(common+line_args({**shared, **line})))
        for number, task in enumerate(tasks, 1):
            out = {"line":number, "fonts":run(task)}
            print(json.dumps(out, ensure_ascii=True, allow_nan=False), flush=True)
    except (OSError, ValueError, OverflowError, ft.FT_Exception) as exc:
        parser.error(str(exc))


if __name__ == "__main__":
    main()
