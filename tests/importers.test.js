const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { parseBookmarks, scan } = require('../importers');

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'capsa-imp-'));
const media = { put: () => 'mind-media://f/x.png' };

test('bookmarks: nested folders become tags, entities decoded, javascript: links dropped', () => {
  const html = `<DL><DT><H3>Work</H3><DL><DT><H3>Docs &amp; Specs</H3><DL><DT><A HREF="https://a.example/1" ADD_DATE="1700000000">Tom &amp; Jerry&#8217;s</A></DL></DL><DT><A HREF="javascript:alert(1)">bad</A></DL>`;
  const r = parseBookmarks(html);
  assert.strictEqual(r.length, 1); assert.strictEqual(r[0].url, 'https://a.example/1'); assert.strictEqual(r[0].title, 'Tom & Jerry’s');
  assert.deepStrictEqual(r[0].folders, ['Work', 'Docs & Specs']); assert.strictEqual(r[0].created, 1700000000000);
});
test("bookmarks: single-quoted and unquoted HREF are read", () => {
  const r = parseBookmarks(`<DL><DT><A HREF='https://s.example/' ADD_DATE='5'>single</A><DT><A HREF=https://u.example/>bare</A></DL>`);
  assert.deepStrictEqual(r.map((x) => x.url), ['https://s.example/', 'https://u.example/']);
});
test('bookmarks: a damaged 2 MB file is parsed quickly', () => {
  for (const junk of ['<H3>'.repeat(500000), '<A HREF="x">'.repeat(160000), '<DL>'.repeat(400000)]) { const t = Date.now(); parseBookmarks(junk); assert.ok(Date.now() - t < 1500); }
});
test('bookmarks: 50,000 links parse in about a second', () => {
  const html = '<DL>' + Array.from({ length: 50000 }, (_, i) => `<DT><A HREF="https://e.example/${i}">n${i}</A>`).join('') + '</DL>';
  const t = Date.now(); assert.strictEqual(parseBookmarks(html).length, 50000); assert.ok(Date.now() - t < 3000);
});
test('a shortcut that loops back into the folder imports each note once', () => {
  const dir = tmp(); fs.writeFileSync(path.join(dir, 'note.txt'), 'hello'); fs.mkdirSync(path.join(dir, 'sub'));
  try { fs.symlinkSync(dir, path.join(dir, 'sub', 'loop')); } catch { return; } // symlinks may be unavailable
  assert.strictEqual(scan([dir], media).notes.length, 1);
});
test('a huge text file is skipped, not loaded', () => {
  const dir = tmp(); fs.writeFileSync(path.join(dir, 'small.txt'), 'ok');
  const fd = fs.openSync(path.join(dir, 'huge.txt'), 'w'); fs.ftruncateSync(fd, 300e6); fs.closeSync(fd); // 300 MB (sparse)
  const r = scan([dir], media);
  assert.deepStrictEqual(r.notes.map((n) => n.title), ['small']); assert.strictEqual(r.skipped.length, 1);
});
