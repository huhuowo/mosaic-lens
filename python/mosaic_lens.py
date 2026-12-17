# SPDX-License-Identifier: MIT
"""按固定网格比较自有单行截图与本机字体。可选缓存仅存本地字体的字形。"""

import argparse
import copy
import json
import math
import time
from pathlib import Path

import freetype as ft
import numpy as np
from PIL import Image

from alphabets import ALPHABETS, alphabet, variants
from glyph_bank import bank, project, raster


def alphabet_arguments(parser, *, inline=False):
    group = parser.add_mutually_exclusive_group()
    group.add_argument("--extended", action="store_true", help="基本区加扩展 A 区 U+3400–U+4DBF")
    group.add_argument("--alphabet", choices=ALPHABETS,
                       help="默认 U+4E00–U+9FFF。han 含简繁汉字、英文、数字和标点，"
                            "hans 和 hant 使用相同字表，仅在同分时分别优先简体和繁体")
    group.add_argument("--charset", type=Path, help="UTF-8 字表文件，忽略换行")
    if inline:
        group.add_argument("--chars", help="直接给出候选字符")
    parser.add_argument("--extra", default="", help="补充候选字符，保留空格，使用时停用字形缓存")


def arguments():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.ArgumentDefaultsHelpFormatter)
    p.add_argument("image", type=Path, help="本地 PNG 或其他 Pillow 支持的图片")
    p.add_argument("--font", required=True, type=Path, help="本地字体文件")
    p.add_argument("--face-index", type=int, default=0, help="字体集合中的序号，从 0 开始")
    p.add_argument("--size", type=float, required=True, help="字号，原图像素")
    p.add_argument("--weight", type=float, help="可变字体 wght 轴")
    p.add_argument("--reference", nargs=2, type=int, metavar=("W", "H"), help="缩放前的宽高，默认同输入")
    p.add_argument("--block", type=int, required=True, help="原图方格边长")
    p.add_argument("--origin", nargs=2, type=int, default=(0, 0), metavar=("X", "Y"), help="网格原点")
    p.add_argument("--offset", nargs=2, type=float, default=(0.5, 0.5), metavar=("DX", "DY"),
                   help="像素化时相对格子左上角的取样点")
    p.add_argument("--row", type=int, required=True, help="起始格行号，从 0 开始")
    p.add_argument("--rows", type=int, required=True, help="格行数")
    p.add_argument("--x", type=float, required=True, help="首字起点")
    p.add_argument("--baseline", type=int, required=True, help="自上而下的基线纵坐标")
    p.add_argument("--advance", type=float, required=True, help="每字步长，可含小数")
    p.add_argument("--count", type=int, required=True, help="字数")
    p.add_argument("--fg", type=int, default=0, help="前景灰度")
    p.add_argument("--bg", type=int, default=255, help="背景灰度")
    p.add_argument("--gamma", type=float, default=1.0, help="字形覆盖率的指数")
    p.add_argument("--radius", type=int, default=1, help="实图测量半径，1 代表中心 3×3 像素")
    alphabet_arguments(p, inline=True)
    p.add_argument("--compare", action="append", default=[], metavar="句子", help="比较整句，可重复")
    p.add_argument("--top", type=int, default=5, help="每字显示的前 N 个候选")
    p.add_argument("--json", action="store_true",
                   help="输出 JSON。variants 仅列出各字位首个候选的简繁对应关系，不参与评分")
    p.add_argument("--also-font", type=Path, action="append", default=[], help="额外字体，可重复")
    p.add_argument("--cache", type=Path, help="本机字形缓存目录。自定义字表不写入缓存")
    p.add_argument("--evidence", action="store_true", help="在 JSON 中列出采样位置、实测和模拟值")
    p.add_argument("--margin", type=float, default=1.0, help="统计距最小 RMSE 不超过此灰度差的字数")
    p.add_argument("--ties", action="store_true", help="在 JSON 中展开全部最低误差同分字")
    p.add_argument("--compact", action="store_true", help="省略缺字清单，只列数量")
    return p


def open_face(a):
    face = ft.Face(str(a.font), index=a.face_index)
    if a.weight is not None:
        # Read the numeric axes directly. Some bilingual name records cannot be
        # sorted by freetype-py 2.5, even though the variation data is valid.
        from fontTools.ttLib import TTFont
        with TTFont(a.font, fontNumber=a.face_index, lazy=True) as font:
            axes = font["fvar"].axes if "fvar" in font else []
        axis = next((ax for ax in axes if ax.axisTag == "wght"), None)
        if axis is None:
            raise ValueError("此字体没有 wght 轴，请省略 --weight 或换用可变字体")
        if not axis.minValue <= a.weight <= axis.maxValue:
            raise ValueError(f"wght 须在 {axis.minValue} 到 {axis.maxValue} 之间")
        face.set_var_design_coords([a.weight if ax.axisTag == "wght" else ax.defaultValue for ax in axes])
    face.set_char_size(0, round(a.size * 64), 72, 72)
    return face


def measure_axis(grid, delta, block, ref, actual, radius, name):
    # 字形从原始格子的指定点取样。截图测量始终在缩放后格子的中央。
    sample = grid + math.floor(delta)
    center = np.floor((grid + block / 2) * actual / ref).astype(np.int64)
    if np.any((sample < 0) | (sample >= ref) | (center < radius) | (center + radius >= actual)):
        raise ValueError(f"{name} 方向取样点或测量区域越界，请检查网格、参考宽高和测量半径")
    if np.any((center - radius + 0.5) * ref < grid * actual) or np.any(
            (center + radius + 0.5) * ref >= (grid + block) * actual):
        raise ValueError(f"{name} 方向测量区域跨格，请减小 --radius 或使用更大图片")
    return sample, center


def observations(a, image):
    w, h = a.reference or image.size
    if min(w, h) <= 0 or not (0 <= a.baseline <= h):
        raise ValueError("参考宽高须为正数，基线须在图内")
    if math.floor(a.x) < 0 or math.floor(a.x + a.count * a.advance) > w or a.rows * a.block > h + a.block:
        raise ValueError("文字区域或格行越界，请检查字数、步长、行数与参考宽高")
    ox, oy = a.origin
    dx, dy = a.offset
    b = a.block
    # 每个字占 [floor(x+i*advance), floor(x+(i+1)*advance))，按取样像素归属字位。
    starts = np.floor(a.x + np.arange(a.count + 1) * a.advance).astype(np.int64)
    cols = (starts - ox - math.floor(dx) + b - 1) // b
    lengths = np.diff(cols)
    if np.any(lengths == 0):
        raise ValueError("有字位没有采样列，无法独立评分")
    grid_x = ox + np.arange(cols[0], cols[-1]) * b
    grid_y = oy + (a.row + np.arange(a.rows)) * b
    sx, cx = measure_axis(grid_x, dx, b, w, image.width, a.radius, "X")
    sy, cy = measure_axis(grid_y, dy, b, h, image.height, a.radius, "Y")
    # 透明像素按所选背景合成后转为亮度。
    rgba = image.convert("RGBA")
    base = Image.new("RGBA", image.size, (a.bg, a.bg, a.bg, 255))
    base.alpha_composite(rgba)
    pixels = np.asarray(base.convert("L"))
    r = a.radius
    gray = np.array([[pixels[y-r:y+r+1, x-r:x+r+1].mean() for x in cx] for y in cy])
    return sx - np.repeat(starts[:-1], lengths), sy - a.baseline, gray, lengths


def match(a):
    if min(a.count, a.block, a.rows, a.top) < 1 or min(a.radius, a.face_index) < 0:
        raise ValueError("字数、块大小、格行数和 top 须为正，测量半径和字体序号不能为负")
    if not math.isfinite(a.margin) or not 0 <= a.margin <= 255:
        raise ValueError("误差容差应在 0 到 255 之间")
    if not all(math.isfinite(v) for v in [a.x, a.advance, a.size, a.gamma]) or (
            a.advance < 1 or a.size < 1 or a.gamma <= 0):
        raise ValueError("坐标须有限，字号与步长至少为 1，gamma 须为正数")
    if not all(0 <= v < a.block for v in a.offset):
        raise ValueError("取样偏移须在格子内")
    if not (0 <= a.fg <= 255 and 0 <= a.bg <= 255) or a.fg == a.bg:
        raise ValueError("前背景须为不同的 0–255 灰度")
    if any(len(s) != a.count for s in a.compare):
        raise ValueError("每个 --compare 句子的字符数须等于 --count")
    if a.size > 512 or a.count > 256 or a.rows > 256 or a.block > 65536:
        raise ValueError("请缩小到单行文字，检查字号、行数和格距")
    with Image.open(a.image) as image:
        xs, ys, gray, lengths = observations(a, image)
    face = open_face(a)
    chars = a.chars
    if a.alphabet is not None:
        chars = alphabet(a.alphabet)
    elif a.charset is not None:
        chars = a.charset.read_text(encoding="utf-8-sig").replace("\n", "")
    elif chars is None:
        chars = "".join(map(chr, range(0x4E00, 0xA000)))
        if a.extended:
            chars += "".join(map(chr, range(0x3400, 0x4DC0)))
    chars = "".join(dict.fromkeys(chars + a.extra))
    if not chars:
        raise ValueError("字表为空")
    if len(chars)>100000:
        raise ValueError("一次最多比较 100000 个字符")
    phrases = "".join(dict.fromkeys("".join(a.compare)))
    absent = [ch for ch in phrases if not face.get_char_index(ord(ch))]
    if absent:
        raise ValueError(f"比较句有缺字，无法评分 {absent!r}")
    missing = [ch for ch in chars if not face.get_char_index(ord(ch))]
    missing_set = set(missing)
    usable = [ch for ch in chars if ch not in missing_set]
    if not usable:
        raise ValueError(f"字体不含任何候选字，共缺 {len(missing)} 个，例如 {missing[:10]!r}")
    # 句子可含字表外的字符，不能让它们改变逐字搜索的候选集合。
    meta, ink, state = bank(a, face, usable)
    indexes = {ch: i for i, ch in enumerate(usable)}
    extra = [c for c in phrases if c not in indexes]
    if extra:
        more, pixels = raster(face, extra)
        more[:, 0] += len(ink)
        meta = np.concatenate((meta, more))
        ink = np.concatenate((ink, pixels))
        indexes.update({c: len(usable)+i for i, c in enumerate(extra)})
    cuts = np.cumsum(lengths) - lengths
    table = a.bg + (a.fg - a.bg) * (np.arange(256) / 255) ** a.gamma
    positions = []
    fits = [{"text": text, "sse": 0., "by_position": []} for text in a.compare]
    best_loss = 0.
    for i, (start, length) in enumerate(zip(cuts, lengths)):
        sub = slice(start, start+length)
        measured = gray[:,sub]
        if measured.size * len(indexes) > 12_000_000:
            raise ValueError("单字采样过多，请减少格行数或缩小字表")
        predicted = table[project(meta, ink, xs[sub], ys)]
        losses = ((predicted-measured)**2).sum(axis=(1,2))
        all_errors = np.sqrt(losses / measured.size)
        column = all_errors[:len(usable)]
        order = np.argsort(column, kind="stable")
        best = float(column[order[0]])
        best_loss += losses[order[0]]
        peers = np.flatnonzero(column-best <= 1e-9)
        close = int(np.count_nonzero(column-best <= a.margin+1e-9))
        gap = float(column[order[1]]-best) if len(order) > 1 else None
        pos = {"within_margin": close, "runner_up_gap": gap, "position": i+1, "samples": measured.size, "tied_best": len(peers),
               "top": [{"char": usable[j], "rmse": float(column[j])} for j in order[:a.top]]}
        if a.ties:
            pos["peers"] = "".join(usable[j] for j in peers)
        if a.evidence:
            pos.update(sample_x=xs[sub].tolist(), sample_y=ys.tolist(),
                       observed=measured.round(3).tolist(),
                       top_prediction=predicted[order[0]].round(3).tolist())
        positions.append(pos)
        for fit in fits:
            char = fit["text"][i]
            j = indexes[char]
            fit["sse"] += float(losses[j])
            error = float(all_errors[j])
            item = {"char": char, "rmse": error, "in_alphabet": j < len(usable),
                    "strictly_better": int(np.count_nonzero(column < error-1e-9)),
                    "equal_in_alphabet": int(np.count_nonzero(abs(column-error) <= 1e-9))}
            if a.evidence:
                item["predicted"] = predicted[j].round(3).tolist()
            fit["by_position"].append(item)
    for fit in fits:
        fit["rmse"] = math.sqrt(fit.pop("sse")/gray.size)
    fits.sort(key=lambda f:f["rmse"])
    # Map the displayed candidates only after scoring. A mapping says nothing
    # about which spelling or tied candidate was used in the source image.
    first_choices = "".join(pos["top"][0]["char"] for pos in positions)
    result = {"margin": a.margin, "font": a.font.name, "cache": state, "candidates": len(usable),
              "missing_count": len(missing), "positions": positions, "sentences": fits,
              "variants": variants(first_choices),
              "samples": gray.size, "best_grid_rmse": math.sqrt(best_loss/gray.size),
              "low_contrast": bool(np.ptp(gray)<8)}
    if not a.compact:
        result["missing"] = missing
    return result


def run(a):
    runs = []
    for path in dict.fromkeys([a.font]+a.also_font):
        local = copy.copy(a)
        local.font = path
        then = time.perf_counter()
        result = match(local)
        result["seconds"] = round(time.perf_counter()-then,4)
        runs.append(result)
    return sorted(runs, key=lambda r:r["best_grid_rmse"])


def main():
    import sys
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(errors="backslashreplace")
    parser = arguments()
    a = parser.parse_args()
    try:
        runs = run(a)
    except (ValueError, OSError, OverflowError, ft.FT_Exception) as exc:
        parser.error(str(exc))
    if a.json:
        print(json.dumps(runs if a.also_font else runs[0], ensure_ascii=True, allow_nan=False))
        return
    for result in runs:
        print(f"{result['font']}  可用 {result['candidates']} 字，排除缺字 {result['missing_count']} 个。"
              f"字形缓存 {result['cache']}，耗时 {result['seconds']} 秒。")
        print(f"逐字最低误差合计 RMSE {result['best_grid_rmse']:.4f}。首选不能证明原文。")
        if result["low_contrast"]:
            print("取样几乎同色，信息不足。")
        for pos in result["positions"]:
            items = "  ".join(f"{c['char']!r} {c['rmse']:.5f}" for c in pos["top"])
            print(f"容差内 {pos['within_margin']} 字", end="  ")
            print(f"第 {pos['position']} 字，{pos['samples']} 点，最优共 {pos['tied_best']} 字  {items}")
        if result["variants"]:
            print("以下仅列各字位首个候选的简繁对应关系，不参与评分，也不能排除同分字。")
            for entry in result["variants"]:
                pairs = [label + entry[key] for key, label in (("simplified", "简 "), ("traditional", "繁 "))
                         if entry[key]]
                print(f"第 {entry['position']} 字 {entry['char']}  {'  '.join(pairs)}")
        for phrase in result["sentences"]:
            print(f"整句 RMSE {phrase['rmse']:.5f}  {phrase['text']}")


if __name__ == "__main__":
    main()
