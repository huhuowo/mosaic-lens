'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const { detect } = require('../grid.js');

// Synthetic black/grey tiles. Integrating the pixel area simulates rescaling
// to a noninteger pitch. Optional noise includes weak 8-pixel block seams.
function sample(pitch, ox, oy, { rows = 5, cols = 36, jitter = 0,
  binary = false, contrast = 210, integrate = true } = {}) {
  const width = Math.round(cols * pitch), height = Math.round(rows * pitch);
  const data = new Uint8ClampedArray(width * height * 4);
  let seed = 12345;
  const random = () => ((seed = (1664525 * seed + 1013904223) >>> 0) / 4294967296);
  const cells = Array.from({ length: Math.ceil(rows) + 3 }, () =>
    Array.from({ length: Math.ceil(cols) + 3 }, () => {
      const ink = random() > 0.64;
      return 240 - contrast * (ink ? (binary ? 1 : 0.25 + random() * 0.75) : 0);
    }));
  function axis(pos, origin) {
    const cell = Math.floor((pos + (integrate ? 0 : 0.5) - origin) / pitch);
    const mix = integrate ? Math.max(0, pos + 1 - (origin + (cell + 1) * pitch)) : 0;
    return [cell + 1, mix];
  }
  for (let y = 0, i = 0; y < height; ++y) {
    const [r, dy] = axis(y, oy);
    for (let x = 0; x < width; ++x, i += 4) {
      const [c, dx] = axis(x, ox);
      const line = row => cells[row][c] * (1 - dx) + cells[row][c + 1] * dx;
      const v = line(r) * (1 - dy) + line(r + 1) * dy;
      const seams = ((x >> 3) + (y >> 3)) % 2 - 0.5;
      data[i] = data[i + 1] = data[i + 2] = v + jitter * (random() - 0.5 + 0.35 * seams);
      data[i + 3] = 255;
    }
  }
  return { data, width, height };
}

function check(p, x, y, options, tolerance = 0.32) {
  const image = sample(p, x, y, options);
  const grid = detect(image);
  const label = JSON.stringify({ p, x, y, grid });
  assert.ok(grid, label);
  assert.ok(grid.quality > 0 && grid.quality <= 1, label);
  assert.ok(grid.pitch >= 3 && grid.pitch <= 40, label);
  assert.ok(Math.abs(grid.pitch - p) * image.width / p < tolerance * 1.6, label);
  for (const [v, expected] of [[grid.ox, x], [grid.oy, y]]) {
    assert.ok(v >= 0 && v < grid.pitch, label);
    const diff = Math.abs(v - expected);
    assert.ok(Math.min(diff, Math.abs(grid.pitch - diff)) < tolerance, label);
  }
}

test('browser script exposes the same API without Node globals', () => {
  const context = {};
  vm.runInNewContext(fs.readFileSync(require.resolve('../grid.js'), 'utf8'), context);
  const image = sample(9, 0, 4);
  const before = image.data.slice();
  assert.deepEqual({ ...context.MosaicGrid.detect(image) }, detect(image));
  assert.deepEqual(image.data, before);
});

test('integer pitches 3 through 40 including exact half-period aliases', () => {
  for (let p = 3; p <= 40; ++p) check(p, (p + 1) % 5 % p, p - 1, { binary: true }, 0.001);
});

test('fractional boundaries, scaling, independent noise and 8px seams', () => {
  for (const p of [3.45, 5.7, 6.6, 8.2, 11.375, 12.5, 15.33, 19.85, 29.45, 38.9]) {
    check(p, 0.83 * p, 0.21 * p, { rows: 3.1, jitter: 14 });
    check(p, 0.12 * p, 0.68 * p, { rows: 8, jitter: 5, contrast: 65 });
  }
});

test('nearest-neighbour scaling and long crops', () => {
  check(9.75, 5.25, 2.6, { integrate: false, jitter: 5 }, 0.6);
  check(17.23, 4.1, 13.85, { cols: 245, rows: 3, jitter: 8 });
});

test('one horizontal boundary can anchor a short crop', () => {
  check(12, 5, 9, { rows: 1.4, cols: 55, binary: true });
});

test('blank, transparent, weak, random noise and malformed inputs', () => {
  const transparent = sample(12, 4, 1);
  for (let i = 3; i < transparent.data.length; i += 4) transparent.data[i] = 0;
  for (const image of [null, {}, { width: 12, height: 12, data: [] }, transparent,
    sample(12, 5, 3, { contrast: 0 }), sample(15, 2, 5, { contrast: 3 })]) {
    assert.equal(detect(image), null);
  }
  const noise = sample(10, 2, 1);
  let seed = 12;
  for (let i = 0; i < noise.data.length; i += 4) {
    seed = (seed * 16807) % 2147483647;
    noise.data[i] = noise.data[i + 1] = noise.data[i + 2] = seed % 256;
  }
  assert.equal(detect(noise), null);
});
