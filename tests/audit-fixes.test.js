const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { load } = require('./helpers/extract');

const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/\r\n/g, '\n');
const app = load('renderer/app.js', { consts: ['clip'] });

test('card previews: a huge note or title is cut before it reaches the page', () => {
  assert.strictEqual(app.clip('short', 300), 'short');
  const big = app.clip('x'.repeat(2_000_000), 1200);
  assert.strictEqual(big.length, 1201, 'the preview is the limit plus the ellipsis');
  assert.ok(big.endsWith('…'));
  assert.ok(/clip\(it\.title, 300\)/.test(read('renderer/app.js')), 'card titles use it');
  assert.ok(/previewText\(clip\(body, 1200\)\)/.test(read('renderer/app.js')), 'card bodies use it');
});
test('card previews: a code note only splits the start of its text into lines', () => {
  assert.ok(/c\.body\.slice\(0, 6000\)\.split/.test(read('renderer/sections.js')));
});
test('long unbroken words wrap inside the card', () => {
  const css = read('renderer/style.css');
  assert.ok(/\.card h3\{[^}]*overflow-wrap:anywhere/.test(css));
  assert.ok(/\.card p\{[^}]*overflow-wrap:anywhere/.test(css));
});
test('narrow windows: the tabs get their own row, so none is hidden behind the search box', () => {
  const css = read('renderer/style.css');
  const m = /@media\(max-width:1080px\)\{#top\{([^}]*)\}#nav\{([^}]*)\}#searchwrap\{([^}]*)\}#actions\{([^}]*)\}\}/.exec(css);
  assert.ok(m, 'the narrow-window rule exists');
  assert.ok(/flex-wrap:wrap/.test(m[1]) && /height:auto/.test(m[1]));
  assert.ok(/min-width:200px/.test(m[3]), 'the search box keeps a usable width');
});
test('the page has no font preloads that the real font requests never reuse', () => {
  assert.ok(!/rel="preload"/.test(read('renderer/index.html')));
});
test('background learning pauses between items so it does not hold a whole core', () => {
  const src = read('renderer/smart.js');
  assert.ok(/const began = performance\.now\(\);/.test(src));
  assert.ok(/await _sleep\(Math\.min\(500, \(performance\.now\(\) - began\)/.test(src));
  assert.ok(/document\.hasFocus\(\) \? 1\.5 : 0\.1/.test(src), 'it pauses longer while the window is in use');
});
