// SPDX-License-Identifier: MIT
// Grid boundaries are image coordinates: the transition from pixels 6 to 7 is at 7.
(function () {
  'use strict';
  const TAU = 2 * Math.PI;

  // Project local contrast onto each axis. RMS keeps edges confined to a
  // small part of the text visible. Transparent pixels composite over white.
  function projections({ data, width, height }) {
    const x = new Float64Array(width), y = new Float64Array(height);
    const row = new Float64Array(width);
    for (let j = 0, i = 0; j < height; ++j) {
      let left = 0;
      for (let k = 0; k < width; ++k, i += 4) {
        const grey = (77 * data[i] + 150 * data[i + 1] + 29 * data[i + 2]) / 256;
        const v = 255 + (grey - 255) * (data[i + 3] / 255);
        if (k) x[k] += (v - left) ** 2;
        if (j) y[j] += (v - row[k]) ** 2;
        row[k] = left = v;
      }
    }
    return [clean(x, height), clean(y, width)];
  }

  function clean(profile, count) {
    for (let i = 1; i < profile.length; ++i) profile[i] = Math.sqrt(profile[i] / count);
    const sorted = profile.slice(1).sort();
    const floor = sorted[Math.floor(sorted.length * 0.25)];
    // Suppress weak ringing and background noise, even on flat JPEG areas.
    const threshold = Math.max(2, floor * 1.1 + 0.8);
    let mass = 0, peak = 0;
    for (let i = 1; i < profile.length; ++i) {
      profile[i] = Math.max(0, profile[i] - threshold);
      mass += profile[i];
      peak = Math.max(peak, profile[i]);
    }
    return { profile, mass, peak };
  }

  // Folding at the true pitch puts transitions at one phase. The first
  // circular moment measures agreement and gives a subpixel offset.
  function moment({ profile, mass }, frequency) {
    const angle = TAU * frequency, c = Math.cos(angle), s = Math.sin(angle);
    let real = 0, imag = 0;
    for (let i = profile.length - 1; i >= 0; --i) {
      const next = c * real - s * imag + profile[i];
      imag = s * real + c * imag;
      real = next;
    }
    return { strength: Math.hypot(real, imag) / mass, phase: Math.atan2(imag, real) };
  }

  // Bound the initial scan on large screenshots, then refine on the full crop.
  function strongestWindow(axis) {
    const limit = 2048, a = axis.profile;
    if (a.length <= limit) return axis;
    let mass = 0, best = 0, start = 0;
    for (let i = 0; i < a.length; ++i) {
      mass += a[i] - (i >= limit ? a[i - limit] : 0);
      if (mass > best) {
        best = mass;
        start = Math.max(0, i + 1 - limit);
      }
    }
    return { profile: a.subarray(start, start + limit), mass: best };
  }

  function detect(image) {
    if (!image) return null;
    const { data, width, height } = image;
    if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) ||
        width < 10 || height < 2 || !data || data.length !== 4 * width * height) return null;
    const [x, y] = projections(image);
    if (!(x.peak >= 4 && y.peak >= 3 && x.mass >= 2.5 * x.peak)) return null;

    const sx = strongestWindow(x), sy = strongestWindow(y);
    const minF = Math.max(1 / 40, 3 / width), maxF = 1 / 3;
    const step = 1 / (6 * Math.max(sx.profile.length, sy.profile.length));
    const support = Math.min(0.26, 0.09 * (y.mass / y.peak - 1));
    const agreement = (a, b, f) =>
      moment(a, f).strength * (1 - support) + moment(b, f).strength * support;

    // Exact edges can give identical scores at p, p/2, p/3, ... . Prefer
    // the largest supported spacing, with a small prior for typical sizes.
    let best = -1, center = minF;
    function consider(f) {
      const p = 1 / f;
      const prior = 0.04 * Math.log(p) + (p >= 6 && p <= 22 ? 0.01 : 0);
      const score = agreement(sx, sy, f) + prior;
      if (score > best) { best = score; center = f; }
    }
    for (let f = minF; f <= maxF; f += step) consider(f);
    for (let p = 3; p <= 40 && p * 3 <= width; ++p) consider(1 / p);

    // Refine without any prior to avoid moving the peak. Successively
    // tighten the search so a long crop cannot accumulate phase drift.
    let radius = step;
    for (let pass = 0; pass < 6; ++pass) {
      let score = -1, next = center;
      const n = pass ? 4 : Math.max(4, Math.ceil(step * 6 * Math.max(width, height)));
      for (let i = -n; i <= n; ++i) {
        const f = Math.max(minF, Math.min(maxF, center + radius * i / n));
        const value = agreement(x, y, f);
        if (value > score) { score = value; next = f; }
      }
      center = next;
      radius /= n;
    }
    let pitch = 1 / center;
    if (Math.abs(pitch - Math.round(pitch)) * width / pitch < 0.04) pitch = Math.round(pitch);
    const mx = moment(x, 1 / pitch), my = moment(y, 1 / pitch);
    if (mx.strength < 0.39 || my.strength < 0.2) return null;
    function offset(m) {
      const v = (m.phase / TAU + 1) % 1 * pitch;
      return Math.min(v, pitch - v) < 1e-7 ? 0 : v;
    }
    const quality = Math.min(1, (mx.strength * 0.75 + my.strength * 0.25) *
      Math.min(1, x.mass / x.peak / 7) * (0.8 + 0.2 * Math.min(1, y.mass / y.peak - 1)));
    return { pitch, ox: offset(mx), oy: offset(my), quality };
  }

  if (typeof module !== 'undefined' && module.exports) module.exports = { detect };
  else globalThis.MosaicGrid = { detect };
})();
