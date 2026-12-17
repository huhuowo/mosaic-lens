# SPDX-License-Identifier: MIT
"""合成自测。仅使用用户提供的本地中文字体。"""

import argparse
import json
import math
import subprocess
import sys
import tempfile
from pathlib import Path

import freetype as ft
import numpy as np
from PIL import Image

from alphabets import ASCII, COMMON, MIXED, NUMERIC, alphabet
from mosaic_lens import arguments, match, open_face

TEXT = "春风吹来"
ALT = "春雨吹来"
CHARS = "春风吹来雨花开山水"


def synthetic(a, text=TEXT):
    # 独立画出整行，再遍历原图的每个格子复制像素，最后非等比放大。
    face = open_face(argparse.Namespace(**vars(a), size=36))
    canvas = np.full((72, 210), 240, dtype=np.uint8)
    for i, ch in enumerate(text):
        face.load_char(ch, ft.FT_LOAD_NO_HINTING | ft.FT_LOAD_RENDER)
        g = face.glyph
        b = g.bitmap
        if not b.width or not b.rows:
            continue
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
    if a.alphabets:
        check_alphabets(a, image.parent, params)


def check_alphabets(a, folder, params):
    """Build each named cache from one CLI and reuse it from the other."""
    assert len(COMMON) == len(set(COMMON)) == 3755
    assert ASCII == "".join(chr(i) for i in range(32, 127))
    assert len(MIXED) == len(set(MIXED)) == 3876
    assert len(NUMERIC) == len(set(NUMERIC)) == 31
    han = set(alphabet("han"))
    assert len(han) == 5284 and han == set(alphabet("hans")) == set(alphabet("hant"))
    assert set(MIXED + "髮後𰰡") <= han
    image = folder / "fixed.png"
    cache = folder / "cache"
    common = ["--cache", str(cache), "--ties", "--top", "5"]
    here = Path(__file__).parent
    single = [sys.executable, "-B", str(here / "mosaic_lens.py"), str(image), *params[1:],
              "--json", "--compact", *common]
    batch = [sys.executable, "-B", str(here / "batch.py"), str(image), "-", "--font", str(a.font), *common]
    layout = json.loads((here / "example.json").read_text(encoding="utf-8"))
    layout["defaults"]["face_index"] = a.face_index
    if a.weight is not None:
        layout["defaults"]["weight"] = a.weight

    def run_batch(text, *options):
        layout["lines"][0]["compare"] = [text]
        data = json.dumps(layout).encode("ascii")
        output = subprocess.check_output(batch + list(options), input=data)
        return json.loads(output)["fonts"][0]

    cases = [("mixed", "中A0，"), ("ascii", " A0 "), ("numeric", " 07 "),
             ("han", "发髮後门"), ("hans", "发髮後门"), ("hant", "发髮後门")]
    for name, text in cases:
        synthetic(a, text).save(image)
        options = ["--alphabet", name]
        first = json.loads(subprocess.check_output(single + options + ["--compare", text]))
        second = run_batch(text, *options)
        assert first.pop("cache") == "built" and second.pop("cache") == "hit"
        for output in (first, second):
            del output["seconds"]
        assert first == second
        assert first["sentences"][0]["text"] == text and first["sentences"][0]["rmse"] < 0.5
        assert all(ch in pos["peers"] for ch, pos in zip(text, first["positions"]))
        if name in ("han", "hans", "hant"):
            assert first["candidates"] + first["missing_count"] == len(han)
            assert first["variants"] == [
                {"position": 1, "char": "发", "simplified": "", "traditional": "發髮"},
                {"position": 2, "char": "髮", "simplified": "发", "traditional": ""},
                {"position": 3, "char": "後", "simplified": "后", "traditional": ""},
                {"position": 4, "char": "门", "simplified": "", "traditional": "門"},
            ]
            # On a blank row all supported glyphs tie. Check both the complete
            # group and the truncated display order after excluding missing glyphs.
            blank_args = arguments().parse_args([str(image), *params[1:], *common, *options,
                                                  "--row", "0", "--rows", "1"])
            tied = match(blank_args)
            missing = set(tied["missing"])
            expected = "".join(c for c in alphabet(name) if c not in missing)
            assert tied["low_contrast"] and tied["cache"] == "hit"
            for pos in tied["positions"]:
                assert pos["peers"] == expected
                assert "".join(item["char"] for item in pos["top"]) == expected[:5]
        elif name in ("ascii", "numeric"):
            assert first["variants"] == []

    # The mapping can contain a supplementary character even if this font lacks it.
    synthetic(a, "蒙A髮0").save(image)
    result = run_batch("蒙A髮0", "--alphabet", "han", "--extra=\U0010ffff")
    assert result["missing_count"] >= 1 and result["candidates"] + result["missing_count"] == len(han) + 1
    assert [item["position"] for item in result["variants"]] == [1, 3]
    assert result["variants"][0]["simplified"] == "蒙𰰡"
    synthetic(a, " A0 ").save(image)
    custom = run_batch(" A0 ", "--alphabet", "numeric", "--extra=-AA ")
    assert custom["cache"] == "off" and custom["candidates"] + custom["missing_count"] == len(NUMERIC) + 1
    assert "A" in custom["positions"][1]["peers"]
    synthetic(a, "    ").save(image)
    spaces = folder / "spaces.txt"
    spaces.write_text(" \n ", encoding="utf-8")
    blank = run_batch("    ", "--charset", str(spaces))
    assert blank["cache"] == "off" and blank["low_contrast"]
    assert all(p["peers"] == " " and p["runner_up_gap"] is None for p in blank["positions"])
    assert len(list(cache.glob("*.npz"))) == len(cases)
    print("通过。简繁混排、简繁对应、扩展区字符、ASCII、数字、首尾空格、前导零、补充字符及缓存隔离。")


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--font", type=Path, required=True)
    p.add_argument("--weight", type=float)
    p.add_argument("--face-index", type=int, default=0)
    p.add_argument("--save-demo", type=Path, help="额外保存合成 PNG 到新文件")
    p.add_argument("--alphabets", action="store_true", help="另测六种等宽字表，需字体支持简繁中文、英文、数字和标点")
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
