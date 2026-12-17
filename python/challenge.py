# SPDX-License-Identifier: MIT
"""Coarse JPEG benchmark. The matcher sees only the file, font and layout."""
import argparse
import hashlib
import json
from pathlib import Path
import random
import subprocess
import sys
import tempfile

import freetype as ft
import numpy as np
from PIL import Image

LAYOUT = {
    "defaults": {"size": 48, "advance": 50, "x": 34, "fg": 26, "bg": 255,
                 "count": 10, "block": 20, "radius": 4, "rows": 2},
    "lines": [{"row": 3, "baseline": 90}, {"row": 10, "baseline": 230}]
}


def make_image(font, seed, out):
    face = ft.Face(str(font))
    face.set_pixel_sizes(0, 48)
    if seed is None:
        lines = ["爷爷把流星藏进了衣柜", "道伞摘腔政睁阉贝闽怕"]
    else:
        letters = [chr(i) for i in range(0x4e00, 0xa000) if face.get_char_index(i)]
        if len(letters) < 20:
            raise ValueError("Need at least 20 Chinese characters in this font")
        sample = random.Random(seed).sample(letters, 20)
        lines = ["".join(sample[:10]), "".join(sample[10:])]
    # A separate full-canvas renderer. No use of the matcher's glyph cache.
    image = np.full((280, 580), 255, dtype=np.uint8)
    for text, baseline in zip(lines, (90, 230)):
        for i, char in enumerate(text):
            if not face.get_char_index(ord(char)):
                raise ValueError(f"Missing U+{ord(char):04X} in font")
            face.load_char(char, ft.FT_LOAD_NO_HINTING | ft.FT_LOAD_RENDER)
            g = face.glyph
            b = g.bitmap
            if b.pixel_mode != ft.FT_PIXEL_MODE_GRAY or b.pitch <= 0:
                raise ValueError("Use a grayscale outline font")
            alpha = np.array(b.buffer, dtype=np.uint32).reshape(b.rows, b.pitch)[:, :b.width]
            x, y = 34 + 50*i + g.bitmap_left, baseline - g.bitmap_top
            dest = image[y:y+b.rows, x:x+b.width]
            if x < 0 or y < 0 or dest.shape != alpha.shape:
                raise ValueError("Glyph outside benchmark bounds")
            dest[:] = ((255-alpha)*dest + alpha*26 + 127)//255
    squares = image[::20, ::20].repeat(20, axis=0).repeat(20, axis=1)
    Image.fromarray(squares).save(out, format="JPEG", quality=78)
    return lines


def score(text, result):
    positions = result["positions"]
    if len(positions) != len(text) or result["sentences"]:
        raise ValueError("Unexpected prediction shape or candidate hints")
    unique = tied = 0
    for char, item in zip(text, positions):
        if char in item["peers"]:
            if item["tied_best"] == 1:
                unique += 1
            else:
                tied += 1
    return {"usable_chars": result["candidates"], "samples": result["samples"],
            "unique_correct": unique, "tied_correct": tied, "miss": len(text)-unique-tied,
            "best_group_size": [p["tied_best"] for p in positions],
            "within_one_gray_level": [p["within_margin"] for p in positions]}


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--font", required=True, type=Path)
    p.add_argument("--seed", type=int, help="Two lines of random characters instead of the fixed case")
    p.add_argument("--reveal", action="store_true", help="Include the synthetic answer after scoring")
    a = p.parse_args()
    with tempfile.TemporaryDirectory() as tmp:
        image = Path(tmp)/"sample.jpg"
        lines = make_image(a.font, a.seed, image)
        command = [sys.executable, "-B", str(Path(__file__).with_name("batch.py")),
                   str(image), "-", "--font", str(a.font.resolve()), "--cache", tmp,
                   "--extended", "--top", "10", "--ties"]
        raw = subprocess.run(command, input=json.dumps(LAYOUT).encode("ascii"),
                             stdout=subprocess.PIPE, check=True).stdout
        results = [json.loads(line)["fonts"][0] for line in raw.splitlines()]
        if len(results) != len(lines):
            raise ValueError("Missing predictions")
        report = {"seed": a.seed, "sha256": hashlib.sha256(image.read_bytes()).hexdigest(),
                  "lines": [score(text, r) for text, r in zip(lines, results)]}
        if a.reveal:
            report["answers"] = lines
        print(json.dumps(report, ensure_ascii=not a.reveal or (sys.stdout.encoding or "").lower() not in ("utf-8", "utf8"), indent=2))


if __name__ == "__main__":
    main()
