# SPDX-License-Identifier: MIT
"""Independent whole-line Pillow fixtures for the proportional matcher."""

import argparse
import json
from pathlib import Path
import random
import subprocess
import sys
from tempfile import TemporaryDirectory

from PIL import Image, ImageDraw, ImageFont, ImageStat
from alphabets import ASCII, MIXED
from mixed import arguments, match, slots


def fixture(path, face, text, mode, block, *, size=36, x=8, baseline=42, origin=(0, 0), fg=0, bg=255):
    font = ImageFont.truetype(str(face), size, layout_engine=ImageFont.Layout.BASIC)
    assert font.getlength('W') > font.getlength('i')
    raw = Image.new('L', (int(x + font.getlength(text)) + 12, baseline+15), bg)
    ImageDraw.Draw(raw).text((x, baseline), text, anchor='ls', font=font, fill=fg)
    mosaic = Image.new('L', raw.size, bg)
    for y in range(origin[1], raw.height-block+1, block):
        for left in range(origin[0], raw.width-block+1, block):
            box = left, y, left+block, y+block
            if mode == 'mean':
                value = round(ImageStat.Stat(raw.crop(box)).mean[0])
            else:
                d = block//2 if mode == 'center' else 0
                value = raw.getpixel((left+d, y+d))
            mosaic.paste(value, box)
    mosaic.save(path)
    return [path, '--font', face, '--size', size, '--x', x, '--baseline', baseline,
            '--fg', fg, '--bg', bg, '--mode', mode, '--block', block, '--origin', *origin, '--json']


def invoke(args):
    command = [sys.executable, '-B', Path(__file__).with_name('mixed.py'), *args]
    run = subprocess.run(list(map(str, command)), stdout=subprocess.PIPE, check=True)
    return json.loads(run.stdout)


def sweep_ascii(path, face):
    """Report the first-ranked string and ties separately for each sampling model."""
    shuffled = ''.join(random.Random(7).sample(ASCII, len(ASCII)))
    for mode in ('corner', 'center', 'mean'):
        correct = tied = 0
        for start in range(0, len(shuffled), 12):
            text = shuffled[start:start+12]
            args = fixture(path, face, text, mode, 3, origin=(1, 2))
            args.extend(['--count', len(text), '--alphabet', 'ascii'])
            result = match(arguments().parse_args(list(map(str, args))))
            correct += sum(c == t for c, t in zip(text, result['top'][0]['text']))
            tied += sum(len(pos['peers']) > 1 for pos in result['positions'])
        print(f'{face.name} {mode}: {correct}/95 first-ranked characters, {tied} ambiguous')


def main():
    p = argparse.ArgumentParser()
    p.add_argument('--font', type=Path, required=True, help='Proportional font covering Chinese and ASCII')
    p.add_argument('--save-demo', type=Path, help='Write the mixed corner fixture as a new PNG')
    p.add_argument('--sweep-font', type=Path, action='append', default=[],
                   help='Optional full ASCII sweep in an additional proportional font. Repeatable.')
    a = p.parse_args()
    assert len(ASCII) == 95 and ASCII == ''.join(map(chr, range(32, 127)))
    choices, known = slots(r'\A\a\#\汉\@\?\\ @?', 10, ASCII)
    assert known == list(range(1, 9)) and ''.join(choices[:8]) == 'Aa#汉@?\\ '
    assert len(choices[8]) == 52 and choices[9] == ASCII
    assert slots('汉', 1, 'A一㐀𠀀!') == (['一㐀𠀀'], [])
    for bad in ['?', '汉汉', '\\']:
        try:
            slots(bad, 2, ASCII)
        except ValueError:
            continue
        raise AssertionError(f'accepted invalid pattern {bad!r}')
    with TemporaryDirectory() as d:
        path = Path(d) / 'line.png'
        correct = total = 0
        for text, alphabet, mode, block in [('Wi 27.A!', 'ascii', 'center', 3),
                                             ('订单 Wi-27.50', 'mixed', 'corner', 3),
                                             ('总价￥83.07', 'mixed', 'mean', 4),
                                             ('2026-09-18', 'numeric', 'center', 3)]:
            args = fixture(path, a.font, text, mode, block)
            # Only geometry, alphabet name and length cross the process boundary.
            result = invoke([*args, '--count', len(text), '--alphabet', alphabet])
            assert not result['literal_positions'] and not result['sentences']
            assert not result['low_contrast'] and result['runner_up_gap'] > 0, result['top']
            if alphabet == 'mixed':
                assert result['candidates'] == len(MIXED)
            if alphabet == 'ascii':
                assert result['candidates'] == 95
            best = result['top'][0]
            assert best['text'] == text and best['rmse'] == 0, result['top']
            total += len(text)
            correct += sum(c == t for c, t in zip(text, best['text']))
            print(alphabet, mode, block, result['seconds'], best, flush=True)
            if alphabet == 'mixed' and mode == 'corner' and a.save_demo:
                with a.save_demo.open('xb') as output:
                    output.write(path.read_bytes())
        print(f'Unconstrained slots: {correct}/{total} with known lengths and layout')

        # Do not credit the three fixed symbols in the pattern as predictions.
        args = fixture(path, a.font, '订单 Wi-27.50', 'mean', 4, origin=(1, 2), fg=211, bg=20)
        result = invoke([*args, '--pattern', '汉汉 Aa-##.##'])
        assert result['literal_positions'] == [3, 6, 9]
        assert result['top'][0]['text'] == '订单 Wi-27.50'
        assert result['top'][0]['rmse'] == 0
        print('Template: 8 inferred slots, 3 supplied literals')

        args = fixture(path, a.font, ' 3.50 ', 'mean', 3, size=28, origin=(1, 2), fg=211, bg=20)
        search = [*args, '--count', 6, '--alphabet', 'numeric', '--evidence']
        blind = invoke(search)
        checked = invoke([*search, '--compare', ' 3,50 ', '--compare', ' 3.50 '])
        assert checked['top'] == blind['top'] and checked['top'][0]['text'] == ' 3.50 '
        right, wrong = checked['sentences']
        assert right['rmse'] == 0 < wrong['rmse']
        assert checked['observed'] == right['predicted'] == checked['top'][0]['predicted']
        assert blind['variants'] == []
        missing = path.with_name('missing.ttf')
        multi = invoke([*search, '--also-font', missing, '--also-font', a.font])
        assert len(multi['fonts']) == 1 and multi['fonts'][0]['top'] == blind['top']
        assert multi['font_gap'] is None and multi['tied_fonts'] == 1
        assert multi['skipped'][0]['font'] == missing.name and multi['skipped'][0]['error']
        invalid = [sys.executable, '-B', Path(__file__).with_name('mixed.py'), *search,
                   '--font', missing, '--also-font', path]
        failed = subprocess.run(list(map(str, invalid)), capture_output=True)
        assert failed.returncode != 0 and not failed.stdout and b'missing.ttf' in failed.stderr

        args = fixture(path, a.font, ' ', 'corner', 16, size=10)
        tie = invoke([*args, '--count', 1, '--alphabet', 'ascii', '--top', 1])
        assert tie['low_contrast'] and tie['tied_best'] > 1 and tie['runner_up_gap'] == 0
        assert len(tie['positions'][0]['peers']) == tie['tied_best']
        # A blank line is deliberately uninformative. Swapping alphabet order
        # must change only tie order, without removing the other reading.
        args = fixture(path, a.font, '发', 'corner', 16, size=10)
        for order in ('發发', '发發'):
            tied = invoke([*args, '--pattern', '汉', '--alphabet', 'ascii', '--extra', order])
            assert tied['low_contrast'] and tied['tied_best'] == 2
            assert tied['positions'][0]['peers'] == order
            assert tied['variants'][0]['char'] == order[0]
        print('Comparison isolation, leading/trailing spaces and insufficient evidence: OK')
        for face in a.sweep_font:
            sweep_ascii(path, face)


if __name__ == '__main__':
    main()
