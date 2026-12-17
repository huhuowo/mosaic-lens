# SPDX-License-Identifier: MIT
"""用一行已知的未像素化文字，局部搜索本机字体及等宽排版参数。"""

import argparse
import json
import math
from pathlib import Path

import freetype as ft
import numpy as np
from PIL import Image

from mosaic_lens import open_face


def arguments():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("image", type=Path, help="本地明文截图")
    p.add_argument("--text", required=True, help="一行已知文字，包含实际空格和标点")
    p.add_argument("--font", type=Path, action="append", required=True, help="候选字体文件，可重复")
    p.add_argument("--face-index", type=int, default=0, help="各字体集合中使用的序号，从 0 开始")
    p.add_argument("--weight", type=float, help="可变字体 wght 轴，静态字体请省略")
    p.add_argument("--reference", type=int, nargs=2, metavar=("W", "H"), help="缩放前的整图宽高")
    p.add_argument("--size", type=float, required=True, help="预估字号，搜索 ±2 px，步长 0.25")
    p.add_argument("--x", type=float, required=True, help="预估首字起点，搜索 ±2 px，步长 0.5")
    p.add_argument("--baseline", type=int, required=True, help="预估基线，搜索 ±2 px，步长 1")
    p.add_argument("--advance", type=float, required=True, help="预估每字步长，搜索 ±1 px，步长 0.25")
    p.add_argument("--fg", type=int, default=0, help="前景灰度")
    p.add_argument("--bg", type=int, default=255, help="背景灰度")
    p.add_argument("--gamma", type=float, default=1, help="字形覆盖率指数")
    return p


def nearby(center, steps, step):
    """初值优先，相同栅格结果时保留更接近初值的参数。"""
    yield center
    for i in range(1, steps + 1):
        yield center - step * i
        yield center + step * i


def prepare(a):
    if not a.text.strip() or len(a.text.splitlines()) != 1 or "\n" in a.text or "\r" in a.text:
        raise ValueError("--text 须为一行含可见文字的明文")
    if not all(map(math.isfinite, (a.x, a.advance, a.size, a.gamma))) or (
            min(a.size, a.advance) < 1 or a.gamma <= 0 or a.face_index < 0):
        raise ValueError("坐标须有限，字号与步长至少为 1，gamma 须为正数，字体序号不能为负")
    if not (0 <= a.fg <= 255 and 0 <= a.bg <= 255) or a.fg == a.bg:
        raise ValueError("前背景须为不同的 0–255 灰度")
    with Image.open(a.image) as source:
        w, h = a.reference or source.size
        if min(w, h) <= 0 or not (0 <= a.baseline <= h and 0 <= a.x < w):
            raise ValueError("参考尺寸、起点或基线超出图像范围")
        # 所有候选用同一矩形求误差，额外留出字号、字距和基线的搜索余量。
        roi = (max(0, math.floor(a.x - 5 - a.size * 0.2)),
               max(0, math.floor(a.baseline - 5 - a.size * 1.3)),
               min(w, math.ceil(a.x + (len(a.text)-1) * (a.advance+1) + a.size * 1.3 + 5)),
               min(h, math.ceil(a.baseline + a.size * 0.5 + 5)))
        layer = Image.new("RGBA", source.size, (a.bg, a.bg, a.bg, 255))
        layer.alpha_composite(source.convert("RGBA"))
        gray = layer.convert("L")
        if source.size != (w, h):
            # 仅重采样待比较区域，不分配整张参考大图。
            box = (roi[0] * source.width / w, roi[1] * source.height / h,
                   roi[2] * source.width / w, roi[3] * source.height / h)
            gray = gray.resize((roi[2]-roi[0], roi[3]-roi[1]), Image.Resampling.BILINEAR, box=box)
        else:
            gray = gray.crop(roi)
    observed = np.asarray(gray, dtype=np.float64)
    if observed.max() == observed.min():
        raise ValueError("所选区域全为单色，无法校准")
    return roi, observed


def layouts(a, left):
    # floor(x+i*advance) 会让不同参数产生完全相同的像素序列，只渲染一次。
    choices = {}
    for advance in nearby(a.advance, 4 if len(a.text) > 1 else 0, 0.25):
        if advance < 1:
            continue
        for x in nearby(a.x, 4, 0.5):
            if x < 0:
                continue
            starts = tuple(math.floor(x + i * advance) - left for i in range(len(a.text)))
            choices.setdefault(starts, []).append((x, advance))
    return choices


def rasterize(face, text, size, table):
    face.set_char_size(0, round(size * 64), 72, 72)
    cache = {}
    for ch in dict.fromkeys(text):
        face.load_char(ch, ft.FT_LOAD_NO_HINTING | ft.FT_LOAD_RENDER)
        glyph = face.glyph
        b = glyph.bitmap
        if b.width and b.rows and (b.pixel_mode != ft.FT_PIXEL_MODE_GRAY or b.num_grays != 256 or b.pitch <= 0):
            raise ValueError(f"{ch!r} 未生成 8 位灰度位图")
        data = np.asarray(b.buffer, dtype=np.uint8).reshape(b.rows, b.pitch)[:, :b.width]
        cache[ch] = (glyph.bitmap_left, glyph.bitmap_top, table[data])
    return [cache[ch] for ch in text]


def fit_font(a, path, observed, roi, choices):
    face = open_face(argparse.Namespace(**{**vars(a), "font": path}))
    missing = [ch for ch in dict.fromkeys(a.text) if not face.get_char_index(ord(ch))]
    if missing:
        raise ValueError(f"明文缺字 {missing!r}")
    table = (np.arange(256) / 255) ** a.gamma
    h, w = observed.shape
    best = None
    for size in nearby(a.size, 8, 0.25):
        if size < 1:
            continue
        glyphs = rasterize(face, a.text, size, table)
        above = max(top for _, top, _ in glyphs)
        below = max(mask.shape[0] - top for _, top, mask in glyphs)
        # 整个字形都须可见。裁掉笔画的布局不应因比较范围更小而胜出。
        bases = [y for y in nearby(a.baseline, 2, 1) if
                 roi[1] <= y - above and y + below <= roi[3] and roi[1] <= y <= roi[3]]
        if not bases or above + below == 0:
            continue
        canvas = np.full((h, w), a.bg, dtype=np.float64)
        for starts, params in choices.items():
            line = np.zeros((above + below, w), dtype=np.float64)
            for start, (bearing, top, mask) in zip(starts, glyphs):
                if not mask.size:
                    continue
                x, y = start + bearing, above - top
                if x < 0 or x + mask.shape[1] > w:
                    break
                dest = line[y:y+mask.shape[0], x:x+mask.shape[1]]
                dest += (1 - dest) * mask
            else:
                line = a.bg + (a.fg - a.bg) * line
                for baseline in bases:
                    y = baseline - above - roi[1]
                    canvas.fill(a.bg)
                    canvas[y:y+len(line)] = line
                    error = float(np.mean((canvas - observed) ** 2))
                    if best is None or error < best[0]:
                        best = (error, size, baseline, params)
    if best is None:
        raise ValueError("搜索范围内没有完全落在图内的可用字形，请核对明文、字号、起点和步长")
    error, size, baseline, params = best
    x, advance = params[0]
    return {"font": str(path), "face_index": a.face_index, "weight": a.weight,
            "size": size, "x": x, "baseline": baseline, "advance": advance,
            "fg": a.fg, "bg": a.bg, "gamma": a.gamma, "rmse": math.sqrt(error),
            "equivalent_layouts": len(params)}


def calibrate(a):
    roi, observed = prepare(a)
    choices = layouts(a, roi[0])
    ranking, skipped, warnings = [], [], []
    for path in dict.fromkeys(a.font):
        try:
            ranking.append(fit_font(a, path, observed, roi, choices))
        except (OSError, ValueError, ft.FT_Exception) as exc:
            skipped.append({"font": str(path), "reason": str(exc)})
    ranking.sort(key=lambda item: item["rmse"])
    best = ranking[0] if ranking else None
    background = math.sqrt(float(np.mean((observed - a.bg) ** 2)))
    if not best:
        warnings.append("无可用字体，详见 skipped")
    else:
        if best["rmse"] >= background:
            warnings.append("最佳候选未优于纯背景，不能据此推断字体")
        if len(ranking) > 1 and ranking[1]["rmse"] - best["rmse"] <= 1e-9:
            warnings.append("多个字体同分，无法唯一确定")
        if best["equivalent_layouts"] > 1:
            warnings.append("多个起点或步长组合对应相同字位，已优先保留接近初值的参数")
        if len(a.text) == 1:
            warnings.append("单字无法估计字距，已沿用输入值")
        if any(abs(best[k] - getattr(a, k)) >= limit - 1e-9 for k, limit in (
                ("size", 2), ("x", 2), ("baseline", 2), ("advance", 1))):
            warnings.append("最优参数位于搜索边缘，可用新值再校准一次")
    return {"best": best, "ranking": ranking, "skipped": skipped, "roi": roi,
            "background_rmse": background, "warnings": warnings}


def main():
    parser = arguments()
    try:
        result = calibrate(parser.parse_args())
    except (ValueError, OSError, OverflowError) as exc:
        parser.error(str(exc))
    print(json.dumps(result, ensure_ascii=True, indent=2))
    return 0 if result["best"] else 2


if __name__ == "__main__":
    raise SystemExit(main())
