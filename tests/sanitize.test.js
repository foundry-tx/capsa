const test = require('node:test');
const assert = require('node:assert');
const { sanitizeItem, sanitizeData, saveable } = require('../sanitize');
const good = (o = {}) => ({ id: 'a1', type: 'note', created: 1700000000000, updated: 1700000000000, title: 't', text: 'x', tags: ['a'], ...o });
const opts = { httpUrl: (u) => /^https?:\/\//.test(u), isLocalVideo: () => false };

test('a good item passes through unchanged in substance', () => {
  const it = sanitizeItem(good(), opts);
  assert.strictEqual(it.id, 'a1'); assert.deepStrictEqual(it.tags, ['a']); assert.strictEqual(it.title, 't');
});
test('tags that are not a list become an empty list (the original blank-screen bug)', () => {
  assert.deepStrictEqual(sanitizeItem(good({ tags: 'oops' }), opts).tags, []);
  assert.deepStrictEqual(sanitizeItem(good({ tags: [1, null, 'ok', { x: 1 }] }), opts).tags, ['ok']);
  assert.deepStrictEqual(sanitizeItem(good({ tags: undefined }), opts).tags, []);
});
test('bad ids are rejected, including prototype tricks', () => {
  for (const id of ['__proto__', 'constructor', '', 5, null, 'a b', 'x'.repeat(300), 'a/b']) assert.strictEqual(sanitizeItem(good({ id }), opts), null, String(id));
  assert.strictEqual(sanitizeItem(good({ type: 7 }), opts), null);
  assert.strictEqual(sanitizeItem(null, opts), null);
  assert.strictEqual(sanitizeItem('x', opts), null);
});
test('timestamps are repaired', () => {
  const it = sanitizeItem(good({ created: '1700000000000', updated: 'nope' }), opts);
  assert.strictEqual(it.created, 1700000000000); assert.strictEqual(it.updated, 1700000000000);
  assert.ok(Number.isFinite(sanitizeItem(good({ created: undefined, updated: undefined }), opts).created));
});
test('wrong-typed fields are dropped and huge strings are cut', () => {
  const it = sanitizeItem(good({ title: 5, summary: { a: 1 }, text: 'x'.repeat(31e6), ocr: 'y'.repeat(11e6) }), opts);
  assert.strictEqual(it.title, undefined); assert.strictEqual(it.summary, undefined);
  assert.strictEqual(it.text.length, 30e6, 'only far past anything a person saves'); assert.strictEqual(it.ocr.length, 10e6);
});
test('unsafe links and remote images are removed', () => {
  assert.strictEqual(sanitizeItem(good({ url: 'javascript:alert(1)' }), opts).url, undefined);
  assert.strictEqual(sanitizeItem(good({ url: 'file:///etc/passwd' }), opts).url, undefined);
  assert.strictEqual(sanitizeItem(good({ url: 'https://example.com/a' }), opts).url, 'https://example.com/a');
  assert.strictEqual(sanitizeItem(good({ image: 'https://tracker.example/p.gif' }), opts).image, undefined, 'a tracking pixel in a shared file is not loaded');
  assert.strictEqual(sanitizeItem(good({ image: 'https://cdn.example/p.png' }), { ...opts, remoteImages: true }).image, 'https://cdn.example/p.png');
  assert.strictEqual(sanitizeItem(good({ image: 'mind-media://f/abc123.png' }), opts).image, 'mind-media://f/abc123.png');
  assert.ok(sanitizeItem(good({ image: 'data:image/png;base64,iVBORw0KGgo=' }), opts).image);
  assert.strictEqual(sanitizeItem(good({ image: 'file:///etc/passwd' }), opts).image, undefined);
  assert.strictEqual(sanitizeItem(good({ image: 'data:text/html;base64,PHNjcmlwdD4=' }), opts).image, undefined);
});
test('colors, palettes, pdf and flags are checked', () => {
  const it = sanitizeItem(good({ color: 'red;x', palette: ['#fff', 'bad', 5], pdf: { file: 'mind-media://f/../x.exe' }, pinned: 'yes' }), opts);
  assert.strictEqual(it.color, null); assert.deepStrictEqual(it.palette, ['#fff']); assert.strictEqual(it.pdf, undefined); assert.strictEqual(it.pinned, true);
  assert.deepStrictEqual(sanitizeItem(good({ pdf: { file: 'mind-media://f/abc.pdf', pages: 3 } }), opts).pdf, { file: 'mind-media://f/abc.pdf', pages: 3 });
});
test('later and readDone stay timestamps', () => {
  const it = sanitizeItem(good({ later: 1700000000000, readDone: 1700000000001 }), opts);
  assert.strictEqual(it.later, 1700000000000); assert.strictEqual(it.readDone, 1700000000001);
});
test('whole library: duplicates keep the newest, junk is dropped, limits hold', () => {
  const d = sanitizeData({ items: [good({ title: 'old', updated: 1 }), good({ title: 'new', updated: 5 }), null, 7, { id: 'z' }, good({ id: '__proto__' })], spaces: [{ id: 's1', name: 'n', rule: 'r' }, { id: '__proto__', name: 'x', rule: 'y' }, 'bad'], deleted: { a: 5, b: 'x', __proto__: 1 }, theme: 'neon' }, opts);
  assert.strictEqual(d.items.length, 1); assert.strictEqual(d.items[0].title, 'new');
  assert.deepStrictEqual(d.spaces, [{ id: 's1', name: 'n', rule: 'r' }]);
  assert.deepStrictEqual(d.deleted, { a: 5 }); assert.strictEqual(d.theme, undefined);
  assert.strictEqual(sanitizeData({ items: 'x' }), null); assert.strictEqual(sanitizeData(null), null);
});
test('a hostile file cannot flood the library', () => {
  const items = Array.from({ length: 250000 }, (_, i) => ({ id: 'i' + i, type: 'note', created: 1 }));
  assert.ok(sanitizeData({ items }, opts).items.length <= 200000);
});
test('JSON with "__proto__" keys does not pollute anything', () => {
  const d = sanitizeData(JSON.parse('{"items":[{"id":"p1","type":"note","created":1,"__proto__":{"polluted":true},"x":{"__proto__":{"polluted":true}}}]}'), opts);
  assert.strictEqual({}.polluted, undefined); assert.strictEqual(d.items[0].polluted, undefined);
});
test('saveable: what the window may save', () => {
  assert.ok(saveable({ id: 'a', type: 'note', created: 1 }));
  assert.ok(!saveable({ type: 'note', created: 1 })); assert.ok(!saveable({ id: 'a', type: 'note', created: '1' }));
  assert.ok(!saveable({ id: '__proto__', type: 'note', created: 1 })); assert.ok(!saveable(null));
});

test('colour palettes survive loading: { hex, pct } entries and plain hex strings are kept, junk is dropped', () => {
  const it = sanitizeItem({ id: 'p', type: 'image', created: 1, tags: [], palette: [{ hex: '#ff0000', pct: 60 }, '#00ff00', { hex: 'javascript:x' }, { hex: '#123', pct: 'NaN' }, 5, null] });
  assert.deepEqual(it.palette, [{ hex: '#ff0000', pct: 60 }, '#00ff00']);
});

test('picture previews (ThumbHash) and the preview marker pass through unchanged', () => {
  const it = sanitizeItem({ id: 't', type: 'image', created: 1, tags: [], image: 'mind-media://f/abc.jpg', w: 400, h: 300, th: 'YJqGPQw7sFlslqhFafSE+Q6oJ1h2iHB2Rw==', thV: 1 });
  assert.equal(it.th, 'YJqGPQw7sFlslqhFafSE+Q6oJ1h2iHB2Rw=='); assert.equal(it.thV, 1); assert.equal(it.w, 400); assert.equal(it.h, 300);
});
