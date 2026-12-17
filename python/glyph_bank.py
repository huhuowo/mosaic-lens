# SPDX-License-Identifier: MIT
"""Local glyph atlas. It never stores the screenshot, queries or candidate list."""

import ctypes
import hashlib
import json
import os
import tempfile
import zlib
import zipfile
from pathlib import Path

import freetype as ft
import numpy as np


def identity(a, letters):
    digest = hashlib.sha256()
    with a.font.open('rb') as source:
        for block in iter(lambda: source.read(1 << 20), b''):
            digest.update(block)
    # Keep the original keys for both Chinese ranges. Named tables can evolve,
    # so include the ordered glyph repertoire in their fingerprint.
    repertoire = [a.alphabet, "".join(letters)] if a.alphabet else a.extended
    spec = [1, ft.version(), a.face_index, a.weight, round(a.size * 64), repertoire]
    digest.update(json.dumps(spec).encode('ascii'))
    return digest.hexdigest()


def raster(face, letters):
    """Store packed bitmaps with bearings, without assuming a fixed ink box."""
    bounds = []
    pixels = bytearray()
    for ch in letters:
        face.load_char(ch, ft.FT_LOAD_NO_HINTING | ft.FT_LOAD_RENDER)
        g = face.glyph
        b = g.bitmap
        bounds.append((len(pixels), g.bitmap_left, -g.bitmap_top, b.width, b.rows, b.pitch))
        if b.width and b.rows:
            if b.pixel_mode != ft.FT_PIXEL_MODE_GRAY or b.num_grays != 256 or b.pitch < b.width:
                raise ValueError('需要 8 位灰度轮廓字体')
            pixels.extend(ctypes.string_at(b._FT_Bitmap.buffer, b.rows*b.pitch))
        if len(pixels) > 384*1024*1024:
            raise ValueError('字形缓存过大，请缩小字号或提供自定义字表')
    return np.array(bounds, dtype=np.int64), np.frombuffer(pixels, np.uint8)


def bank(a, face, letters):
    """Never create a cache for a user-supplied alphabet."""
    if a.cache is None or a.chars is not None or a.charset is not None or a.extra:
        return (*raster(face, letters), 'off')
    folder = a.cache.expanduser()
    folder.mkdir(parents=True, exist_ok=True)
    key = identity(a, letters)
    path = folder / (key + '.npz')
    if path.exists():
        try:
            with np.load(path, allow_pickle=False) as data:
                meta, ink = data['meta'], data['ink']
                if (str(data['key']) != key or meta.shape != (len(letters), 6) or
                        ink.ndim != 1 or ink.dtype != np.uint8 or meta.dtype != np.int64):
                    raise ValueError('cache schema mismatch')
                return meta, ink, 'hit'
        except (zipfile.BadZipFile, KeyError, ValueError, EOFError, zlib.error) as exc:
            raise ValueError(f'缓存损坏，请移走 {path.name} 后重建，或停用 --cache') from exc
    meta, ink = raster(face, letters)
    with tempfile.NamedTemporaryFile(dir=folder, suffix='.tmp', delete=False) as fp:
        name = Path(fp.name)
    try:
        with name.open('wb') as out:
            np.savez_compressed(out, meta=meta, ink=ink, key=key)
        os.replace(name, path)
    finally:
        name.unlink(missing_ok=True)
    return meta, ink, 'built'


def project(meta, ink, xs, ys):
    """Gather the samples from all glyphs for a single character position."""
    offset, left, top, width, height, stride = meta.T
    out = np.zeros((len(meta), len(ys), len(xs)), dtype=np.uint8)
    for j, y in enumerate(ys):
        row = y-top
        within = (row >= 0) & (row < height)
        for i, x in enumerate(xs):
            col = x-left
            ok = within & (col >= 0) & (col < width)
            out[ok,j,i] = ink[(offset + row*stride + col)[ok]]
    return out
