const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const Q = require('../renderer/query');
const { sanitizeItem } = require('../sanitize');
const { load } = require('./helpers/extract');

const L = load('renderer/linkcheck.js', { consts: ['CHECK_EVERY', 'CHECK_HOST_GAP', 'CHECK_PARALLEL', 'CHECK_MAX_RUN'], functions: ['linkCheckDue', 'linkCheckApply'] });
const DAY = 864e5, NOW = 1_800_000_000_000;
const link = (o) => ({ id: 'a' + Math.random().toString(36).slice(2, 8), type: 'link', url: 'https://x.example/p', created: NOW - 400 * DAY, ...o });

test('due: only web links not checked in the last 30 days, oldest check first', () => {
  const items = [
    link({ id: 'fresh', checked: NOW - 3 * DAY }), link({ id: 'old', checked: NOW - 60 * DAY }), link({ id: 'never' }),
    link({ id: 'trash', trashed: true }), link({ id: 'note', type: 'note', url: undefined }), link({ id: 'mail', url: 'mailto:a@b.c' }),
  ];
  assert.deepStrictEqual(L.linkCheckDue(items, NOW).map((i) => i.id), ['never', 'old']);
});
test('due: one run never takes more than the cap', () => {
  const many = Array.from({ length: 5000 }, (_, i) => link({ id: 'i' + i }));
  assert.strictEqual(L.linkCheckDue(many, NOW).length, L.CHECK_MAX_RUN);
});
test('a 404 or 410 marks the page gone, and a later good answer clears it', () => {
  const it = link({});
  assert.strictEqual(L.linkCheckApply(it, { state: 'gone', status: 404 }, NOW), 'gone');
  assert.strictEqual(JSON.stringify(it.gone), JSON.stringify({ at: NOW, status: 404 })); assert.strictEqual(it.checked, NOW); // the helper runs in its own context, so compare as text
  assert.strictEqual(L.linkCheckApply(it, { state: 'ok', status: 200 }, NOW + DAY), 'back');
  assert.strictEqual(it.gone, undefined);
  assert.strictEqual(L.linkCheckApply(link({}), { state: 'gone', status: 410 }, NOW), 'gone');
});
test('a block, a timeout or a lost connection never marks a page as gone', () => {
  for (const r of [{ state: 'unknown', status: 403 }, { state: 'unknown', status: 429 }, { state: 'unknown', status: 503 }, { state: 'unreachable' }, { state: 'gone', status: 500 }, { state: 'gone' }, null, {}]) {
    const it = link({}); L.linkCheckApply(it, r, NOW); assert.strictEqual(it.gone, undefined, JSON.stringify(r));
  }
});
test('an unknown answer keeps an earlier mark, and an unreachable site is tried again soon', () => {
  const it = link({ gone: { at: NOW - 40 * DAY, status: 404 } });
  assert.strictEqual(L.linkCheckApply(it, { state: 'unknown', status: 403 }, NOW), 'unknown'); assert.ok(it.gone && it.checked === NOW);
  const dead = link({}); assert.strictEqual(L.linkCheckApply(dead, { state: 'unreachable' }, NOW), 'unreachable'); assert.strictEqual(dead.checked, undefined);
});
test('search: "gone", "dead" and "broken" find only items marked gone', () => {
  const H = { literal: () => true, wordMatch: () => true, colorMatches: () => true };
  const gone = link({ gone: { at: NOW, status: 404 } }), fine = link({});
  for (const word of ['gone', 'dead', 'broken']) {
    const a = Q.parse(word);
    assert.strictEqual(Q.filtersPass(gone, a, H), true, word); assert.strictEqual(Q.filtersPass(fine, a, H), false, word);
  }
});
test('loading: a damaged or hostile gone flag is dropped, a valid one is kept', () => {
  const mk = (g) => sanitizeItem({ id: 'abc12345', type: 'link', url: 'https://x.example/', title: 't', created: NOW, gone: g, checked: NOW });
  assert.deepStrictEqual(mk({ at: NOW, status: 404 }).gone, { at: NOW, status: 404 });
  for (const bad of ['yes', 5, null, { at: 'x', status: 404 }, { at: NOW, status: 200 }, { at: -1, status: 410 }, { at: NOW, status: 404, __proto__: { x: 1 } , extra: 'y'.repeat(5000) }]) {
    const it = mk(bad); if (bad && bad.at === NOW && bad.status === 404) continue; assert.strictEqual(it.gone, undefined, JSON.stringify(bad));
  }
  assert.strictEqual({}.x, undefined);
});
test('the checker is wired: preload, main, script tag and command menu', () => {
  const root = path.join(__dirname, '..'), rd = (f) => fs.readFileSync(path.join(root, f), 'utf8');
  assert.match(rd('preload.js'), /checkLink: inv\('web:check'\)/);
  const main = rd('main.js'); assert.match(main, /ipcMain\.handle\('web:check'/);
  assert.match(main, /checkUrl\(url\)/, 'the check must use the same address guard as saving a page');
  assert.match(main, /res\.body\.cancel/, 'the check must not download the page');
  assert.match(rd('renderer/index.html'), /<script src="linkcheck\.js"><\/script>/);
  assert.match(rd('renderer/app.js'), /checkSavedLinks/);
});
