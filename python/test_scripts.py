# SPDX-License-Identifier: MIT
"""Cross-font synthetic checks. The recognizer receives neither the source text nor its font identity."""

import argparse
import json
from pathlib import Path
import subprocess
import sys
from tempfile import TemporaryDirectory

import freetype as ft
from PIL import Image, ImageDraw, ImageFont, ImageStat

from alphabets import variants


# Keep the source texts and settings independent of the recognition code.
CASES = [('simplified', '发票号码 07', 'corner', 3),
         ('traditional', '理髮發票 52', 'center', 4),
         ('mixed', '订单編號 Wi-4.2', 'mean', 5)]


def raster(face, text, mode, block, *, size=36, x=8, baseline=42, dimensions=(336, 60)):
    cmap = ft.Face(str(face))
    if any(not cmap.get_char_index(ord(c)) for c in text):
        raise ValueError(f'Fixture font {face.name} does not cover the source line')
    font = ImageFont.truetype(str(face), size, layout_engine=ImageFont.Layout.BASIC)
    raw = Image.new('L', dimensions, 255)
    assert x + font.getlength(text) <= raw.width
    ImageDraw.Draw(raw).text((x, baseline), text, anchor='ls', fill=0, font=font)
    output = Image.new('L', raw.size, 255)
    for y in range(0, raw.height - block + 1, block):
        for left in range(0, raw.width - block + 1, block):
            box = (left, y, left + block, y + block)
            if mode == 'mean':
                value = round(ImageStat.Stat(raw.crop(box)).mean[0])
            else:
                d = block // 2 if mode == 'center' else 0
                value = raw.getpixel((left + d, y + d))
            output.paste(value, box)
    return output


def invoke(path, fonts, count, mode, block, *, size=36, x=8, baseline=42, compare=()):
    command = [sys.executable, '-B', Path(__file__).with_name('mixed.py'), path, '--font', fonts[0],
               '--count', count, '--mode', mode, '--block', block, '--size', size, '--x', x,
               '--baseline', baseline, '--alphabet', 'han', '--json']
    for face in fonts[1:]:
        command.extend(['--also-font', face])
    for text in compare:
        command.extend(['--compare', text])
    return json.loads(subprocess.check_output(list(map(str, command))))


def counterexample(path, face):
    # The first glyph falls between two sampled columns. A visible second
    # glyph can give the line contrast without providing evidence for the first.
    words = ['发+', '發+', '髮+']
    settings = dict(size=20, x=6, baseline=39)
    lines = [raster(face, text, 'corner', 32, dimensions=(96, 64), **settings) for text in words]
    assert all(img.tobytes() == lines[0].tobytes() for img in lines)
    lines[0].save(path)
    blind = invoke(path, [face], 2, 'corner', 32, **settings)
    checked = invoke(path, [face], 2, 'corner', 32, compare=words, **settings)
    assert blind['top'] == checked['top']
    assert all(row['rmse'] == 0 for row in checked['sentences'])
    print(f"Counterexample: {words!r} produce identical blocks, RMSE 0 for all three. "
          f"Line low contrast: {blind['low_contrast']}.", flush=True)


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument('--font', type=Path, action='append', required=True,
                   help='Supply three or more distinct CJK fonts, one flag per file')
    a = p.parse_args()
    if len(set(a.font)) < 3 or len(set(f.name for f in a.font)) != len(a.font):
        p.error('Supply at least three different fonts with distinct basenames')
    multi = variants('发發髮')
    assert set(multi[0]['traditional']) >= set('發髮')
    assert all('发' in row['simplified'] for row in multi[1:])
    exact = hits = total = ambiguous = font_hits = seen = 0
    unique_lines = unique_hits = 0
    with TemporaryDirectory() as directory:
        path = Path(directory) / 'sample.png'
        for source in a.font:
            for name, text, mode, block in CASES:
                raster(source, text, mode, block).save(path)
                # Pass the same list in the same order for every source font.
                result = invoke(path, a.font, len(text), mode, block)
                rows = result['fonts']
                assert not result['skipped'] and len(rows) == len(a.font)
                assert len({(tuple(row['region']), row['samples']) for row in rows}) == 1
                assert all(not row['sentences'] and not row['literal_positions'] for row in rows)
                losses = [row['top'][0]['rmse'] for row in rows]
                assert losses == sorted(losses) and result['font_gap'] == losses[1] - losses[0]
                best = rows[0]
                guess = best['top'][0]['text']
                assert best['variants'] == variants(guess)
                count = sum(c == t for c, t in zip(guess, text))
                ties = [(pos['position'], pos['peers']) for pos in best['positions'] if len(pos['peers']) > 1]
                unique_hits += sum(c == t and len(pos['peers']) == 1
                                   for c, t, pos in zip(guess, text, best['positions']))
                unique_lines += guess == text and not ties
                seen += 1
                total += len(text)
                hits += count
                exact += guess == text
                ambiguous += len(ties)
                font_hits += best['font'] == source.name and result['tied_fonts'] == 1
                scores = ', '.join(f"{r['font']}={r['top'][0]['rmse']:.4f}" for r in rows)
                print(f"{name} {source.name} {mode}/{block}: {guess!r} {count}/{len(text)}, "
                      f"ties {ties!r}, missing glyphs {best['missing_count']}. {scores}", flush=True)
        print(f"First ranked: {exact}/{seen} lines, {hits}/{total} characters, "
              f"{ambiguous} positions with within-font ties. Unique source font: {font_hits}/{seen}.",
              flush=True)
        print(f"Correct without within-font ties: {unique_lines}/{seen} lines, {unique_hits}/{total} characters.")
        counterexample(path, a.font[0])


if __name__ == '__main__':
    main()
