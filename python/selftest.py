# SPDX-License-Identifier: MIT
"""合成自测。仅使用用户提供的本地中文字体。"""

import argparse
import math
import tempfile
from pathlib import Path

import freetype as ft
import numpy as np
from PIL import Image

from mosaic_lens import arguments, match, open_face

TEXT = "春风吹来"
ALT = "春雨吹来"
CHARS = "春风吹来雨花开山水"


def synthetic(a):
    # 独立画出整行，再遍历原图的每个格子复制像素，最后非等比放大。
    face = open_face(argparse.Namespace(**vars(a), size=36))
    canvas = np.full((72, 210), 240, dtype=np.uint8)
    for i, ch in enumerate(TEXT):
        face.load_char(ch, ft.FT_LOAD_NO_HINTING | ft.FT_LOAD_RENDER)
        g = face.glyph
        b = g.bitmap
        pixels = np.array(b.buffer).reshape(b.rows, b.pitch)[:, :b.width]
        left = math.floor(12.75 + i * 45.5) + g.bitmap_left
        top = 49 - g.bitmap_top
        canvas[top:top+b.rows, left:left+b.width] = np.rint(240 - 220 * (pixels / 255) ** 1.2)
    grid = canvas.copy()
    for y in range(1, 71, 4):
        for x in range(2, 210, 4):
            grid[y:y+4, x:x+4] = canvas[y+1, x]
    return Image.fromarray(grid).resize((315, 144), Image.Resampling.NEAREST)


def check(a, image, charset):
    params = [
        str(image), "--font", str(a.font), "--face-index", str(a.face_index),
        "--size", "36", "--reference", "210", "72", "--block", "4",
        "--origin", "2", "1", "--offset", "0.5", "1.5", "--row", "2", "--rows", "14",
        "--x", "12.75", "--baseline", "49", "--advance", "45.5", "--count", "4",
        "--fg", "20", "--bg", "240", "--gamma", "1.2",
    ]
    if a.weight is not None:
        params.extend(["--weight", str(a.weight)])
    parser = arguments()

    def run(*extra):
        return match(parser.parse_args(params + list(extra)))

    charset.write_text(CHARS + "\n春\U0010ffff", encoding="utf-8")
    result = run("--charset", str(charset), "--compare", ALT, "--compare", TEXT)
    assert result["missing"] == ["\U0010ffff"] and result["candidates"] == len(CHARS)
    assert "".join(p["top"][0]["char"] for p in result["positions"]) == TEXT
    assert all(p["tied_best"] == 1 for p in result["positions"])
    first, second = result["sentences"]
    assert first["text"] == TEXT and first["rmse"] < 0.5 < second["rmse"], result
    blank = run("--chars", CHARS, "--row", "0", "--rows", "1", "--top", "1")
    assert all(p["tied_best"] == len(CHARS) and len(p["top"]) == 1 for p in blank["positions"])
    assert all(p["runner_up_gap"] == 0 and p["within_margin"] == len(CHARS) for p in blank["positions"])
    strict = run("--chars", CHARS, "--margin", "0", "--top", "1")
    assert all(p["runner_up_gap"] > 0 and p["within_margin"] == 1 for p in strict["positions"])
    wide = run("--chars", CHARS, "--margin", "255")
    assert all(p["within_margin"] == len(CHARS) for p in wide["positions"])
    for extra, error in [
        (["--margin", "nan"], "容差"),
        (["--row", "18"], "越界"), (["--offset", "4", "1"], "格子内"),
        (["--compare", "春风"], "字符数"), (["--compare", "春风吹\U0010ffff"], "缺字"),
        (["--radius", "5"], "跨格"),
    ]:
        try:
            run("--chars", CHARS, *extra)
        except ValueError as exc:
            assert error in str(exc), exc
        else:
            raise AssertionError(extra)
    print(f"通过。合成原句 {TEXT} RMSE {first['rmse']:.4f}，对照句 {ALT} RMSE {second['rmse']:.4f}。")
    print("已核对逐字结果、整句排序、缺字排除、同分计数、越界、跨格和非法输入。")


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--font", type=Path, required=True)
    p.add_argument("--weight", type=float)
    p.add_argument("--face-index", type=int, default=0)
    p.add_argument("--save-demo", type=Path, help="额外保存合成 PNG 到新文件")
    a = p.parse_args()
    demo = synthetic(a)
    with tempfile.TemporaryDirectory() as tmp:
        image = Path(tmp) / "synthetic.png"
        demo.save(image)
        check(a, image, Path(tmp) / "chars.txt")
        if a.save_demo:
            with a.save_demo.open("xb") as out:
                out.write(image.read_bytes())


if __name__ == "__main__":
    main()
