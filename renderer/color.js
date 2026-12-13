'use strict';
/* Perceptual colour (Track 4). OKLAB is a colour space where equal distances look like equal differences to people,
   so "close colours" and "the main colours of a picture" match what you see. Pure functions: used by the app and by
   the tests (as a Node module).
   - paletteOf(): modified median cut in OKLAB, then swatches ranked by share × chroma² (with a floor for greys, so a
     black-and-white picture still ranks its greys) — the colours you notice, not just the most common pixels.
   - Colour names ("cobalt", "terracotta", "sage") and distances for colour search. */
(function (root) {
  const lin = (c) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
  const gam = (c) => { const v = c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055; return Math.max(0, Math.min(255, Math.round(v * 255))); };
  function rgbToOklab(r, g, b) {
    const R = lin(r), G = lin(g), B = lin(b);
    const l = Math.cbrt(0.4122214708 * R + 0.5363325363 * G + 0.0514459929 * B);
    const m = Math.cbrt(0.2119034982 * R + 0.6806995451 * G + 0.1073969566 * B);
    const s = Math.cbrt(0.0883024619 * R + 0.2817188376 * G + 0.6299787005 * B);
    return [0.2104542553 * l + 0.7936177850 * m - 0.0040720468 * s, 1.9779984951 * l - 2.4285922050 * m + 0.4505937099 * s, 0.0259040371 * l + 0.7827717662 * m - 0.8086757660 * s];
  }
  function oklabToRgb(L, a, b) {
    const l = (L + 0.3963377774 * a + 0.2158037573 * b) ** 3, m = (L - 0.1055613458 * a - 0.0638541728 * b) ** 3, s = (L - 0.0894841775 * a - 1.2914855480 * b) ** 3;
    return [gam(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s), gam(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s), gam(-0.0041960863 * l - 0.7034186147 * m + 1.7076147010 * s)];
  }
  const hexToRgb = (h) => { let x = String(h || '').replace('#', ''); if (x.length === 3) x = [...x].map((c) => c + c).join(''); const n = parseInt(x.slice(0, 6), 16) || 0; return [(n >> 16) & 255, (n >> 8) & 255, n & 255]; };
  const rgbToHex = (r, g, b) => '#' + [r, g, b].map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');
  const labCache = new Map();
  const hexToOklab = (h) => { let v = labCache.get(h); if (!v) { v = rgbToOklab(...hexToRgb(h)); if (labCache.size > 5000) labCache.clear(); labCache.set(h, v); } return v; };
  const chroma = (lab) => Math.hypot(lab[1], lab[2]);
  // Distance in OKLAB × 100: about 2 is "just noticeable", under 10 "close", over 30 "different colours".
  const dist = (p, q) => 100 * Math.hypot(p[0] - q[0], p[1] - q[1], p[2] - q[2]);
  const hexDist = (a, b) => dist(hexToOklab(a), hexToOklab(b));

  // Modified median cut: repeatedly split the box with the most spread × pixels along its widest OKLAB axis at the median.
  function paletteOf(data, k = 6) {
    const px = [];
    const stride = Math.max(1, Math.floor(data.length / 4 / 6000)) * 4; // at most ~6000 samples
    for (let i = 0; i + 3 < data.length; i += stride) if (data[i + 3] > 128) px.push(rgbToOklab(data[i], data[i + 1], data[i + 2]));
    if (!px.length) return [];
    const box = (pts) => {
      const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
      for (const p of pts) for (let c = 0; c < 3; c++) { if (p[c] < lo[c]) lo[c] = p[c]; if (p[c] > hi[c]) hi[c] = p[c]; }
      const span = [hi[0] - lo[0], (hi[1] - lo[1]) * 1.6, (hi[2] - lo[2]) * 1.6]; // colour axes weigh more than lightness
      const axis = span.indexOf(Math.max(...span));
      return { pts, axis, score: span[axis] * pts.length };
    };
    let boxes = [box(px)];
    while (boxes.length < k * 2) { // cut finer than needed, then merge look-alikes
      boxes.sort((a, b) => b.score - a.score);
      const b = boxes[0]; if (b.pts.length < 2 || b.score <= 0) break;
      const s = b.pts.slice().sort((p, q) => p[b.axis] - q[b.axis]), ax = b.axis;
      let mid = s.length >> 1; // cut where the value really changes, so one colour is never split into two blends
      for (let d = 0; d < s.length; d++) { if (mid + d < s.length && s[mid + d][ax] !== s[mid + d - 1][ax]) { mid += d; break; } if (mid - d > 0 && s[mid - d][ax] !== s[mid - d - 1][ax]) { mid -= d; break; } }
      boxes = [...boxes.slice(1), box(s.slice(0, mid)), box(s.slice(mid))];
    }
    let sw = boxes.map((b) => { const m = [0, 0, 0]; for (const p of b.pts) { m[0] += p[0]; m[1] += p[1]; m[2] += p[2]; } return { lab: m.map((v) => v / b.pts.length), n: b.pts.length }; });
    for (let it = 0; it < 3; it++) { // a short refinement: every pixel to its nearest swatch, then each swatch to the mean of its pixels
      const acc = sw.map(() => [0, 0, 0, 0]);
      for (const p of px) { let bi = 0, bd = Infinity; for (let j = 0; j < sw.length; j++) { const q = sw[j].lab, dd = (p[0] - q[0]) ** 2 + (p[1] - q[1]) ** 2 + (p[2] - q[2]) ** 2; if (dd < bd) { bd = dd; bi = j; } } const a = acc[bi]; a[0] += p[0]; a[1] += p[1]; a[2] += p[2]; a[3]++; }
      sw = acc.filter((a) => a[3]).map((a) => ({ lab: [a[0] / a[3], a[1] / a[3], a[2] / a[3]], n: a[3] }));
    }
    const merged = [];
    for (const s of sw.sort((a, b) => b.n - a.n)) {
      const m = merged.find((x) => dist(x.lab, s.lab) < 7);
      if (m) { const t = m.n + s.n; m.lab = m.lab.map((v, i) => (v * m.n + s.lab[i] * s.n) / t); m.n = t; } else merged.push({ ...s });
    }
    const total = merged.reduce((t, s) => t + s.n, 0);
    sw = merged.map((s) => ({ ...s, share: s.n / total, c: chroma(s.lab) }));
    const colourful = sw.some((s) => s.c > 0.05 && s.share > 0.02);
    const FLOOR = 0.035; // greys still count, so monochrome pictures rank their greys by how much they cover
    const rank = (s) => (colourful ? s.share * Math.max(s.c, FLOOR) ** 2 : s.share);
    return sw.filter((s) => s.share >= 0.01).sort((a, b) => rank(b) - rank(a)).slice(0, k)
      .map((s) => ({ hex: rgbToHex(...oklabToRgb(...s.lab)), pct: Math.max(1, Math.round(100 * s.share)) }));
  }

  // Named colours for search. Each name is a point in OKLAB; a picture matches when one of its main colours is near it.
  const NAMES = {
    red: '#d62828', crimson: '#b3122e', scarlet: '#e0301e', maroon: '#7a1020', burgundy: '#6d1a2b', wine: '#722f37', cherry: '#c2185b', rose: '#e8909c',
    pink: '#f4a6c0', blush: '#e8b4b8', magenta: '#c026d3', fuchsia: '#d63fd1', salmon: '#fa8072', coral: '#ff6f61', peach: '#ffc9a3', apricot: '#f8b878',
    orange: '#f77f1e', tangerine: '#f28500', rust: '#a8461f', terracotta: '#c4622d', copper: '#b87333', amber: '#f59e0b', mustard: '#d4a72c', ochre: '#c8902d',
    gold: '#d4a520', yellow: '#f6d93b', lemon: '#fff44f', butter: '#f6e7a3', cream: '#f5edd6', ivory: '#fbf7ec', beige: '#e3d5b8', sand: '#d8c39a',
    tan: '#c8a27a', camel: '#b8895a', khaki: '#bdb176', brown: '#7b4a26', chocolate: '#4e2c18', coffee: '#6f4e37', olive: '#6b7a1f', moss: '#6f7d3a',
    sage: '#9caf88', lime: '#9be23a', green: '#2f9e44', emerald: '#14855b', forest: '#1f5c36', mint: '#a6e8c4', jade: '#00a86b', teal: '#0f8f8a',
    turquoise: '#40e0d0', aqua: '#4fd1d9', cyan: '#22c3e6', sky: '#7cc4f5', blue: '#2563eb', azure: '#2f7fe0', cobalt: '#0047ab', royal: '#2448b8',
    sapphire: '#0f52ba', denim: '#3b5b92', navy: '#1e2a5e', indigo: '#3730a3', periwinkle: '#9aa5ee', lavender: '#b9a7f0', lilac: '#c8a2c8', violet: '#7f3fbf',
    purple: '#6d28d9', plum: '#6e3366', mauve: '#b784a7', white: '#ffffff', snow: '#f8f9fb', silver: '#c4c7cc', gray: '#8a8f98', grey: '#8a8f98',
    slate: '#5f6b7a', charcoal: '#36393f', graphite: '#2b2d31', black: '#0e0f12',
  };
  const NAME_LAB = Object.fromEntries(Object.entries(NAMES).map(([n, h]) => [n, hexToOklab(h)]));
  // A colour asked for by name or hex, as OKLAB; null when the word is not a colour.
  function colourTarget(word) {
    const w = String(word || '').toLowerCase().trim().replace(/^colou?r:/, '');
    if (/^#?[0-9a-f]{6}$/.test(w) || /^#[0-9a-f]{3}$/.test(w)) return hexToOklab(w.startsWith('#') ? w : '#' + w);
    return NAME_LAB[w] || NAME_LAB[w.replace(/\s+/g, '')] || null;
  }
  // How far an item's colours are from a target (lower is closer), counting only colours that cover a real part of it.
  function itemDistance(it, target, minPct = 8) {
    const pal = Array.isArray(it.palette) && it.palette.length ? it.palette : it.color ? [{ hex: it.color, pct: 100 }] : [];
    let best = Infinity;
    for (const p of pal) {
      const hex = typeof p === 'string' ? p : p && p.hex, pct = typeof p === 'string' ? 100 : p.pct ?? 100;
      if (!hex || pct < minPct) continue;
      const d = dist(hexToOklab(hex), target) - Math.min(4, pct / 15); // a colour that covers more of the picture wins a tie
      if (d < best) best = d;
    }
    return best;
  }
  // Greys match greys: a target with almost no colour must not match a pale tint, and the reverse.
  const MATCH = (target) => (chroma(target) < 0.03 ? 9 : 13);

  const api = { rgbToOklab, oklabToRgb, hexToOklab, hexToRgb, rgbToHex, chroma, dist, hexDist, paletteOf, colourTarget, itemDistance, MATCH, NAMES };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.Colour = api;
})(typeof window !== 'undefined' ? window : globalThis);
