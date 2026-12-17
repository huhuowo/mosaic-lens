# SPDX-License-Identifier: MIT
"""明文校准自测。请提供两款字形不同、能绘制测试句的本地中文字体。"""

import argparse
import json
import math
from pathlib import Path
import subprocess
import sys
import tempfile

import freetype as ft
import numpy as np
from PIL import Image

TEXT = "河边开满了小花"
SIZE, X, BASELINE, ADVANCE = 30.5, 13.5, 45, 34.25


def draw(path):
    # 独立生成明文行，不调用校准器的排版或渲染函数。
    face = ft.Face(str(path))
    face.set_char_size(0, round(SIZE * 64), 72, 72)
    data = np.full((64, 272), 245, dtype=np.uint8)
    for i, ch in enumerate(TEXT):
        if not face.get_char_index(ord(ch)):
            raise ValueError(f"测试字体缺字 {ch!r}")
        face.load_char(ch, ft.FT_LOAD_NO_HINTING | ft.FT_LOAD_RENDER)
        glyph = face.glyph
        b = glyph.bitmap
        x = math.floor(X + i * ADVANCE) + glyph.bitmap_left
        y = BASELINE - glyph.bitmap_top
        alpha = np.asarray(b.buffer).reshape(b.rows, b.pitch)[:, :b.width] / 255
        data[y:y+b.rows, x:x+b.width] = np.rint(245 - 220 * alpha)
    return Image.fromarray(data)


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--font", type=Path, required=True, help="生成合成明文的字体")
    p.add_argument("--wrong-font", type=Path, required=True, help="作为干扰项的另一种本地字体")
    a = p.parse_args()
    if a.font.samefile(a.wrong_font):
        p.error("须提供两个不同的字体文件")
    rendered = draw(a.font)
    with tempfile.TemporaryDirectory() as tmp:
        image = Path(tmp) / "line.png"
        command = [sys.executable, str(Path(__file__).with_name("calibrate.py")), str(image),
                   "--text", TEXT, "--font", str(a.wrong_font), "--font", str(a.font),
                   "--font", str(Path(tmp) / "missing.ttf"), "--fg", "25", "--bg", "245",
                   "--size", "29.5", "--x", "12", "--baseline", "46", "--advance", "34.75"]
        for scale in (1, 2):
            rendered.resize((272 * scale, 64 * scale), Image.Resampling.NEAREST).save(image)
            extra = ["--reference", "272", "64"] if scale == 2 else []
            run = subprocess.run(command + extra, stdout=subprocess.PIPE, check=True, text=True)
            result = json.loads(run.stdout)
            best = result["best"]
            assert len(result["skipped"]) == 1 and len(result["ranking"]) == 2, result
            assert Path(best["font"]) == a.font, result
            assert best["rmse"] < min(result["ranking"][1]["rmse"], result["background_rmse"]), result
            assert best["baseline"] == BASELINE and abs(best["size"] - SIZE) <= 0.25, result
            expected = [math.floor(X + i * ADVANCE) for i in range(len(TEXT))]
            actual = [math.floor(best["x"] + i * best["advance"]) for i in range(len(TEXT))]
            assert expected == actual, result
            if scale == 1:
                assert best["rmse"] < 0.5 and best["size"] == SIZE, result
            print(f"{scale}× 合成图通过。{a.font.name} RMSE {best['rmse']:.4f}，"
                  f"{a.wrong_font.name} RMSE {result['ranking'][1]['rmse']:.4f}。")


if __name__ == "__main__":
    main()
