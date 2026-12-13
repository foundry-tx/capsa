const test = require('node:test');
const assert = require('node:assert');
const C = require('../renderer/color');

// A fake picture: a list of [hex, share] filled into RGBA pixels.
function pixels(parts, n = 20000) {
  const d = new Uint8ClampedArray(n * 4); let i = 0;
  for (const [hex, share] of parts) { const [r, g, b] = C.hexToRgb(hex); const m = Math.round(n * share); for (let k = 0; k < m && i < n; k++, i++) d.set([r, g, b, 255], i * 4); }
  return d;
}
const near = (a, b, eps = 0.002) => Math.abs(a - b) < eps;

test('OKLAB conversion matches the reference values and round-trips', () => {
  const w = C.hexToOklab('#ffffff'); assert.ok(near(w[0], 1) && near(w[1], 0) && near(w[2], 0));
  const r = C.rgbToOklab(255, 0, 0); assert.ok(near(r[0], 0.628) && near(r[1], 0.2249) && near(r[2], 0.1258), r.join());
  for (const h of ['#0047ab', '#c4622d', '#9caf88', '#123456', '#000000']) assert.equal(C.rgbToHex(...C.oklabToRgb(...C.hexToOklab(h))), h);
});

test('a small vivid colour outranks a large dull background (share x chroma squared)', () => {
  const pal = C.paletteOf(pixels([['#808080', 0.7], ['#f2f2f2', 0.2], ['#e01020', 0.1]]));
  assert.ok(C.hexDist(pal[0].hex, '#e01020') < 3, `first swatch ${pal[0].hex}`);
  assert.equal(pal.length, 3);
  assert.deepEqual(pal.map((p) => p.pct).sort((a, b) => b - a), [70, 20, 10]);
});

test('a black-and-white picture ranks its greys by how much they cover', () => {
  const pal = C.paletteOf(pixels([['#ffffff', 0.15], ['#222222', 0.6], ['#999999', 0.25]]));
  assert.deepEqual(pal.map((p) => p.pct), [60, 25, 15]);
});

test('near-identical shades are merged into one swatch; transparent pixels are ignored', () => {
  const d = pixels([['#3060c0', 0.5], ['#3262c2', 0.5]]);
  assert.equal(C.paletteOf(d).length, 1);
  assert.deepEqual(C.paletteOf(new Uint8ClampedArray(400)), []);
});

test('colour words and hex codes find pictures whose main colours are near them, and not others', () => {
  const blueImg = { palette: [{ hex: '#f4f1ea', pct: 60 }, { hex: '#1546a2', pct: 40 }] };
  const terracottaImg = { palette: [{ hex: '#c56a3c', pct: 55 }, { hex: '#efe6d8', pct: 45 }] };
  const greyImg = { palette: [{ hex: '#8c8f94', pct: 100 }] };
  const hit = (it, w) => C.itemDistance(it, C.colourTarget(w)) < C.MATCH(C.colourTarget(w));
  assert.ok(hit(blueImg, 'cobalt')); assert.ok(hit(blueImg, '#0047ab')); assert.ok(!hit(blueImg, 'red'));
  assert.ok(hit(terracottaImg, 'terracotta')); assert.ok(!hit(terracottaImg, 'cobalt'));
  assert.ok(hit(greyImg, 'grey')); assert.ok(!hit({ palette: [{ hex: '#b9c7e6', pct: 100 }] }, 'gray'), 'a pale blue is not grey');
  assert.ok(!hit({ palette: [{ hex: '#0047ab', pct: 3 }, { hex: '#ffffff', pct: 97 }] }, 'cobalt'), 'a speck of a colour does not count');
  assert.equal(C.colourTarget('banana'), null);
  assert.ok(C.colourTarget('color:Navy'));
});
