# SPDX-License-Identifier: MIT
"""离线比较单行变宽文字的方块马赛克，保留有歧义的整句。"""

import argparse
from functools import lru_cache
from heapq import nsmallest
import json
import math
from pathlib import Path
import string
import sys
import time
import unicodedata

import freetype as ft
import numpy as np
from PIL import Image, ImageDraw, ImageFont

from alphabets import ALPHABETS, alphabet, variants


def arguments():
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.ArgumentDefaultsHelpFormatter)
    p.add_argument('image', type=Path, help='单行原尺寸裁图，保留完整文字，去掉邻行')
    p.add_argument('--font', required=True, type=Path, help='本地字体文件')
    p.add_argument('--also-font', action='append', type=Path, default=[], help='同一布局下的其他字体，可重复')
    p.add_argument('--face-index', type=int, default=0, help='字体集合中的序号')
    p.add_argument('--size', type=int, required=True, help='字号，整数像素')
    p.add_argument('--x', type=int, required=True, help='第一个字符的排版起点')
    p.add_argument('--baseline', type=int, required=True, help='基线纵坐标')
    p.add_argument('--block', type=int, required=True, help='方块边长')
    p.add_argument('--origin', type=int, nargs=2, default=(0, 0), metavar=('X', 'Y'), help='网格原点')
    p.add_argument('--mode', choices=('corner', 'center', 'mean'), default='corner', help='左上、中心或整格均值')
    p.add_argument('--fg', type=int, default=0, help='文字灰度')
    p.add_argument('--bg', type=int, default=255, help='背景灰度')
    p.add_argument('--count', type=int, help='字符总数，包含空格与标点。有模板时可省略')
    p.add_argument('--alphabet', choices=ALPHABETS, default='mixed', help='基础字表')
    p.add_argument('--extra', default='', help='补充字表，保留空格')
    p.add_argument('--pattern', help=r'# 数字，A 大写，a 小写，@ 字母，汉 汉字，? 任意，\ 转义，其他为已知字符')
    p.add_argument('--beam', type=int, default=48, help='每一步保留的前缀数量')
    p.add_argument('--top', type=int, default=5, help='显示整句候选数')
    p.add_argument('--margin', type=float, default=1., help='邻近整句的 RMSE 容差')
    p.add_argument('--compare', action='append', default=[], help='另行比较的等长文字，可重复，不参与搜索')
    p.add_argument('--evidence', action='store_true', help='在 JSON 中附上实测、首选与比较句的灰度矩阵')
    p.add_argument('--json', action='store_true', help='输出 JSON')
    return p


def slots(pattern, count, chars):
    """Separate hard evidence from unknown positions before reading any proposals."""
    if pattern is None:
        if count is None or not 1 <= count <= 256:
            raise ValueError('请给出 1–256 的 --count，或提供 --pattern')
        return [chars] * count, []
    # Unicode names cover supplementary CJK extensions as well as the BMP.
    han = ''.join(c for c in chars if unicodedata.name(c, '').startswith('CJK UNIFIED IDEOGRAPH-'))
    classes = {'#': string.digits, 'A': string.ascii_uppercase, 'a': string.ascii_lowercase,
               '@': string.ascii_letters, '汉': han}
    available = set(chars)
    sets = {key: ''.join(c for c in value if c in available) for key, value in classes.items()}
    sets['?'] = chars
    allowed, literals = [], []
    it = iter(pattern)
    for c in it:
        if c in sets:
            if not sets[c]:
                raise ValueError(f'字表中没有符合模板 {c!r} 的字符')
            allowed.append(sets[c])
        else:
            if c == '\\':
                c = next(it, None)
                if c is None:
                    raise ValueError('模板末尾有未完成的转义')
            literals.append(len(allowed) + 1)
            allowed.append(c)
    if not 1 <= len(allowed) <= 256 or count is not None and len(allowed) != count:
        raise ValueError('模板须为 1–256 位，长度须与 --count 一致')
    return allowed, literals


def grid(a, image):
    w, h = image.size
    b = a.block
    ox, oy = (v % b for v in a.origin)
    nx, ny = (w - ox) // b, (h - oy) // b
    if not nx or not ny or not (0 <= a.x < w and 0 <= a.baseline <= h):
        raise ValueError('图中须有完整方格，文字起点和基线须在图内')
    if w * h > 8_000_000 or h > 1024:
        raise ValueError('请先裁出单行文字，保留完整方格')
    base = Image.new('RGBA', image.size, (a.bg, a.bg, a.bg, 255))
    base.alpha_composite(image.convert('RGBA'))
    region = (ox, oy, ox + nx*b, oy + ny*b)
    crop = np.asarray(base.convert('L').crop(region))
    # The screenshot already contains solid blocks. Read their central pixels.
    observed = crop[b//2::b, b//2::b].astype(np.float32)
    return region, observed


def score_sentence(a, font, image_size, region, observed, text, evidence=False):
    """Re-render as one line, including shared tiles, kerning and trailing whitespace."""
    end_x = a.x + font.getlength(text)
    if end_x > image_size[0] + 0.5:
        raise ValueError('整句排版超出裁图右边界，请检查比较句、字体和留白')
    canvas = Image.new('L', image_size, a.bg)
    ImageDraw.Draw(canvas).text((a.x, a.baseline), text, font=font, anchor='ls', fill=a.fg)
    pixels = np.asarray(canvas.crop(region))
    b = a.block
    if a.mode == 'mean':
        ny, nx = observed.shape
        predicted = np.rint(pixels.reshape(ny, b, nx, b).mean(axis=(1, 3)))
    else:
        offset = b // 2 if a.mode == 'center' else 0
        predicted = pixels[offset::b, offset::b]
    err = predicted.astype(np.float64) - observed
    item = {'text': text, 'rmse': math.sqrt(float(np.mean(err**2))), 'end_x': end_x}
    if evidence:
        item['predicted'] = predicted.astype(np.uint8).tolist()
    return item


def search(a, font, allowed, region, observed, image_width):
    """Use glyph advances to score candidate prefixes on a common sample grid."""
    ox, oy, _, bottom = region
    ny, nx = observed.shape
    b = a.block
    chars = ''.join(dict.fromkeys(''.join(dict.fromkeys(allowed))))
    advances = np.array([round(font.getlength(c)) for c in chars], dtype=np.int64)
    if min(advances) < 1:
        raise ValueError('含零宽字形，请增大字号或改用有独立字宽的字符')
    ids = {c: i for i, c in enumerate(chars)}
    groups = {s: np.array([ids[c] for c in s]) for s in dict.fromkeys(allowed)}
    width = int(max(advances))
    if (len(chars) * (bottom - oy) * (width + 2*b) > 100_000_000
            or len(chars) * ny * math.ceil(width / b) > 12_000_000):
        raise ValueError('字形矩阵过大，请裁小图片或缩小字表、字号')
    ink = np.zeros((len(chars), bottom - oy, width), dtype=np.uint8)
    for i, char in enumerate(chars):
        mask, (left, top) = font.getmask2(char, mode='L', anchor='ls')
        top += a.baseline - oy
        mw, mh = mask.size
        x0, x1 = max(0, left), min(width, left + mw)
        y0, y1 = max(0, top), min(bottom - oy, top + mh)
        if x1 > x0 and y1 > y0:
            data = np.frombuffer(bytes(mask), np.uint8).reshape(mh, mw)
            ink[i, y0:y1, x0:x1] = data[y0-top:y1-top, x0-left:x1-left]

    # Cell ownership at a boundary follows the sampled point, or the center
    # for means. The final whole-line pass removes this approximation.
    offset = 0 if a.mode == 'corner' else b // 2
    table = np.rint(a.bg + (a.fg-a.bg)*np.arange(256)/255).astype(np.uint8)

    @lru_cache(maxsize=8)
    def project(phase):
        if a.mode != 'mean':
            return table[ink[:, offset::b, phase::b]]
        # Pad the exposed edge of a partially shared tile with the background.
        pad = (offset - phase) % b
        first = (phase - offset + pad) // b
        data = np.pad(ink, ((0, 0), (0, 0), (pad, -(pad+width) % b)))
        tiles = table[data].reshape(len(chars), ny, b, -1, b)
        return np.rint(tiles.mean(axis=(2, 4)))[:, :, first:].astype(np.uint8)

    def column(x):
        return np.clip((x - ox - offset + b - 1) // b, 0, nx)

    blank = np.sum((observed-a.bg)**2, axis=0, dtype=np.float64)
    suffix = np.r_[blank[::-1].cumsum()[::-1], 0.]
    lengths = [int(advances[groups[s]].min()) for s in allowed]
    minimum = np.r_[np.cumsum(lengths[::-1])[::-1], 0]
    if a.x + minimum[0] > image_width:
        raise ValueError('按模板和最窄字形计算，文字将超出裁图右边界')

    @lru_cache(maxsize=128)
    def local_errors(x, subset):
        # Prefixes sharing an origin and alphabet share one vectorized projection.
        idx = groups[subset]
        start = int(column(x))
        ends = column(x + advances[idx])
        n = int(max(ends)) - start
        if n:
            phase = ox + start*b + offset - x
            atlas = project(phase)
            delta = atlas[idx, :, :n] - observed[:, start:start+n]
            errors = np.einsum('ijk,ijk->ik', delta, delta, dtype=np.float64)
            losses = (errors * (np.arange(n) < (ends-start)[:, None])).sum(axis=1)
        else:
            losses = np.zeros(len(idx))
        return losses, ends

    @lru_cache(maxsize=128)
    def expand(x, subset, remaining, last):
        idx = groups[subset]
        errors, ends = local_errors(x, subset)
        valid = x + advances[idx] + remaining <= image_width
        losses = errors[valid]
        idx = idx[valid]
        if last:
            losses += suffix[ends[valid]]
        order = np.argsort(losses, kind='stable')[:a.beam]
        return [(float(losses[j]), chars[idx[j]], int(x+advances[idx[j]])) for j in order]

    beam = [(0., '', a.x)]
    for pos, subset in enumerate(allowed):
        # Stable loss-only ordering keeps the alphabet preference on exact ties.
        beam = nsmallest(a.beam, (
            (loss + added, text + c, next_x)
            for loss, text, x in beam
            for added, c, next_x in expand(x, subset, int(minimum[pos+1]), pos+1 == len(allowed))),
            key=lambda state: state[0])
    return [text for _, text, _ in beam]


def prepare(a):
    """Freeze the image samples and template once for the entire font comparison."""
    if not (1 <= a.size <= 256 and a.face_index >= 0 and 1 <= a.block <= 256):
        raise ValueError('字号、格距须在 1–256 之间，字体序号不能为负')
    if not (0 <= a.fg <= 255 and 0 <= a.bg <= 255 and a.fg != a.bg):
        raise ValueError('前背景须为不同的 0–255 灰度')
    if not (1 <= a.top <= a.beam <= 1024 and 0 <= a.margin <= 255):
        raise ValueError('须满足 1 <= top <= beam <= 1024，容差须在 0–255 之间')
    chars = ''.join(dict.fromkeys(alphabet(a.alphabet) + a.extra))
    if len(chars) > 10000 or any(not c.isprintable() for c in chars + ''.join(a.compare)):
        raise ValueError('仅支持单行可打印字符，总字表不超过 10000 字')
    allowed, literals = slots(a.pattern, a.count, chars)
    if any(len(s) != len(allowed) for s in a.compare):
        raise ValueError('--compare 句子须与搜索长度一致，空格和标点也计数')
    with Image.open(a.image) as image:
        region, observed = grid(a, image)
        image_size = image.size
    return chars, allowed, literals, region, observed, image_size


def fit_font(a, path, chars, allowed, literals, region, observed, image_size):
    if not path.is_file():
        raise ValueError('字体文件不存在或不可读')
    face = ft.Face(str(path), index=a.face_index)
    missing = {c for c in chars if not face.get_char_index(ord(c))}
    required = set(''.join(a.compare) + ''.join(allowed[i-1] for i in literals))
    absent = [c for c in sorted(required) if not c.isprintable() or not face.get_char_index(ord(c))]
    if absent:
        raise ValueError(f'比较句或模板中含不可用字符 {absent!r}')
    usable = {s: ''.join(c for c in s if c not in missing) for s in dict.fromkeys(allowed)}
    if '' in usable.values():
        raise ValueError('字体缺少某个字位所需的全部字符')
    allowed = [usable[s] for s in allowed]
    font = ImageFont.truetype(str(path), a.size, index=a.face_index, layout_engine=ImageFont.Layout.BASIC)
    texts = search(a, font, allowed, region, observed, image_size[0])

    def rank(strings, evidence=False):
        results = [score_sentence(a, font, image_size, region, observed, text, evidence) for text in strings]
        return sorted(results, key=lambda item: item['rmse'])

    ranked = rank(texts)
    best = ranked[0]['rmse']
    tied = sum(r['rmse'] <= best + 1e-9 for r in ranked)
    close = sum(r['rmse'] <= best + a.margin + 1e-9 for r in ranked)
    positions = []
    for i, c in enumerate(ranked[0]['text']):
        peers = ''.join(dict.fromkeys(item['text'][i] for item in ranked[:tied]))
        nearby = ''.join(dict.fromkeys(item['text'][i] for item in ranked[:close]))
        gap = next((item['rmse']-best for item in ranked if item['text'][i] != c), None)
        positions.append({'position': i+1, 'literal': i+1 in literals, 'peers': peers,
                          'nearby': nearby, 'alternative_gap': gap})
    result = {
        'font': path.name, 'alphabet': a.alphabet, 'candidates': len(chars) - len(missing),
        'missing_count': len(missing), 'missing_examples': sorted(missing)[:8],
        'count': len(allowed), 'literal_positions': literals, 'positions': positions,
        'variants': variants(ranked[0]['text']), 'block': a.block, 'mode': a.mode,
        'samples': observed.size, 'region': region, 'low_contrast': bool(np.ptp(observed) < 8),
        'beam': a.beam, 'reranked': len(ranked), 'top': ranked[:a.top],
        'runner_up_gap': ranked[1]['rmse'] - best if len(ranked) > 1 else None,
        'tied_best': tied, 'within_margin': close, 'margin': a.margin,
        'sentences': rank(a.compare, a.evidence),
    }
    if a.evidence:
        result['observed'] = observed.astype(np.uint8).tolist()
        result['top'][0] = score_sentence(a, font, image_size, region, observed, ranked[0]['text'], True)
    return result


def match(a):
    shared = prepare(a)
    fonts, skipped = [], []
    for path in dict.fromkeys([a.font, *a.also_font]):
        begin = time.perf_counter()
        try:
            item = fit_font(a, path, *shared)
        except (ValueError, OSError, OverflowError, ft.FT_Exception) as exc:
            if not a.also_font:
                raise
            skipped.append({'font': path.name, 'error': str(exc).replace(str(path), path.name)})
            continue
        item['seconds'] = round(time.perf_counter()-begin, 4)
        fonts.append(item)
    if not fonts:
        details = '，'.join(f"{row['font']}（{row['error']}）" for row in skipped)
        raise ValueError('所有字体均无法评分。' + details)
    if not a.also_font:
        return fonts[0]
    fonts.sort(key=lambda item: item['top'][0]['rmse'])
    best = fonts[0]['top'][0]['rmse']
    return {'fonts': fonts, 'skipped': skipped,
            'font_gap': fonts[1]['top'][0]['rmse'] - best if len(fonts) > 1 else None,
            'tied_fonts': sum(item['top'][0]['rmse'] <= best + 1e-9 for item in fonts)}


def show_font(result):
    print(f"{result['font']}  可用 {result['candidates']} 字，缺字 {result['missing_count']} 个。")
    if result['missing_examples']:
        print('已排除的缺字示例', ' '.join(f'U+{ord(c):04X}' for c in result['missing_examples']))
    if result['low_contrast']:
        print('采样几乎同色，无法可靠判读。')
    print(f"复排 {result['reranked']} 句，最低误差并列 {result['tied_best']} 句，"
          f"容差内 {result['within_margin']} 句。仅统计保留候选。")
    for name, field in [('搜索', 'top'), ('比较', 'sentences')]:
        for item in result[field]:
            print(f"{name}  RMSE {item['rmse']:.5f}  {item['text']!r}")
    if result['variants']:
        print('首选的字形关系仅供核对，不能证明原文。')
        for row in result['variants']:
            print(f"第 {row['position']} 位 {row['char']}  简 {row['simplified'] or '—'}  繁 {row['traditional'] or '—'}")


def main():
    if hasattr(sys.stdout, 'reconfigure'):
        sys.stdout.reconfigure(errors='backslashreplace')
    p = arguments()
    a = p.parse_args()
    begin = time.perf_counter()
    try:
        result = match(a)
    except (ValueError, OSError, OverflowError, ft.FT_Exception) as exc:
        p.error(str(exc))
    result['seconds'] = round(time.perf_counter()-begin, 4)
    if a.json:
        print(json.dumps(result, ensure_ascii=True, allow_nan=False))
        return
    if not a.also_font:
        show_font(result)
        return
    gap = result['font_gap']
    print(f"最低误差并列 {result['tied_fonts']} 款字体。"
          + (f"前两款相差 {gap:.5f}。" if gap is not None else '仅一款字体可评分。'))
    for item in result['fonts']:
        show_font(item)
    for item in result['skipped']:
        print(f"跳过 {item['font']}，{item['error']}", file=sys.stderr)


if __name__ == '__main__':
    main()
