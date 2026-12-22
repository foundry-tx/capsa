const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const { Store } = require('../store');
const tmp = require('./helpers/tmp');

const read = (f) => fs.readFileSync(path.join(__dirname, '..', f), 'utf8').replace(/\r\n/g, '\n');
const item = (i) => ({ id: 'i' + i, type: 'note', created: 1700000000000 + i, updated: 1700000000000 + i, title: 't' + i, text: 'hello', tags: [] });
// A library with 20 items and one snapshot of it, closed cleanly, as it would be after a normal session.
const library = () => {
  const dir = tmp(); const s = new Store(dir, null, null);
  s.write({ upsert: Array.from({ length: 20 }, (_, i) => item(i)) }); s.backup({ force: true }); s.close();
  return dir;
};
const file = (dir) => path.join(dir, 'capsa.db');

test('a zero-byte library file is restored from the newest backup, not opened as an empty library', () => {
  const dir = library(); fs.writeFileSync(file(dir), '');
  const s = new Store(dir, null, null);
  assert.strictEqual(s.load().items.length, 20);
  assert.strictEqual(s.recovered.reason, 'empty');
  assert.ok(s.recovered.from && s.recovered.damagedCopy === null);
  s.close();
});
test('a missing library file next to backups is restored too', () => {
  const dir = library(); fs.rmSync(file(dir));
  const s = new Store(dir, null, null);
  assert.strictEqual(s.load().items.length, 20); assert.strictEqual(s.recovered.reason, 'missing'); s.close();
});
test('a leftover journal is never replayed onto the restored copy', () => {
  const dir = library(); fs.writeFileSync(file(dir), '');
  fs.writeFileSync(file(dir) + '-wal', Buffer.alloc(8192, 9)); fs.writeFileSync(file(dir) + '-shm', Buffer.alloc(32768, 3));
  const s = new Store(dir, null, null);
  assert.strictEqual(s.db.prepare('PRAGMA quick_check').get().quick_check, 'ok');
  assert.strictEqual(s.load().items.length, 20); s.close();
});
test('a brand new library (no backups) still starts empty, with no repair notice', () => {
  const dir = tmp(); const s = new Store(dir, null, null);
  assert.strictEqual(s.load().items.length, 0); assert.strictEqual(s.recovered, undefined); s.close();
});
test('an empty file with no backups starts a new library quietly', () => {
  const dir = tmp(); fs.mkdirSync(path.join(dir, 'backups'), { recursive: true }); fs.writeFileSync(file(dir), '');
  const s = new Store(dir, null, null); assert.strictEqual(s.load().items.length, 0); assert.strictEqual(s.recovered, undefined); s.close();
});
test('a library the person really emptied is not replaced by an old backup', () => {
  const dir = library();
  let s = new Store(dir, null, null); s.write({ remove: s.load().items.map((i) => i.id) }); s.close(); // a real, non-empty file with nothing in it
  assert.ok(fs.statSync(file(dir)).size > 0);
  s = new Store(dir, null, null);
  assert.strictEqual(s.load().items.length, 0, 'stays empty: only a zero-byte or missing file counts as lost');
  assert.strictEqual(s.recovered, undefined); s.close();
});
test('a damaged file is still repaired, and says why', () => {
  const dir = library(); fs.writeFileSync(file(dir), Buffer.alloc(40000, 7));
  const s = new Store(dir, null, null);
  assert.strictEqual(s.load().items.length, 20); assert.strictEqual(s.recovered.reason, 'damaged'); assert.ok(s.recovered.damagedCopy); s.close();
});
test('the repair notice names empty and missing files and tells how to start over', () => {
  const m = /detail: reason === 'empty' \|\| reason === 'missing' \? `The library file was \$\{reason === 'empty' \? 'empty' : 'missing'\}[^`]*delete the backups folder/.exec(read('main.js'));
  assert.ok(m, 'main.js explains it');
});

test('three bad pictures do not switch smart search off: the models are asked before blaming the setup', () => {
  const src = read('renderer/smart.js');
  const m = /\} catch \{\n\s*\/\/ Is it this picture[\s\S]*?healthy = false; try \{ await aiCall\('worker\.js', 'sentence', \['ok'\]\); healthy = true; \}[\s\S]*?if \(healthy\) \{ markFailed\(it\); failed = \[\]; fails = 0; continue; \}\n\s*failed\.push\(it\);\n\s*if \(\+\+fails >= 3\)/.exec(src);
  assert.ok(m, 'a healthy model marks only this item as bad and carries on; a dead one still counts toward switching off');
});
test('a link that cannot load says so, and stops fetching once its retries are used up', () => {
  const src = read('renderer/app.js');
  assert.ok(/const FETCH_TRIES = 8;/.test(src) && /static MAX_TRIES|MAX_TRIES = 8/.test(read('store.js')), 'the two numbers match');
  assert.ok(/if \(j\.stage === 'fetch'\) \{ it\.fetchFailed = true; if \(\(j\.tries \|\| 0\) \+ 1 >= FETCH_TRIES\) delete it\.fetching; dirty\.add\(it\.id\); \}/.test(src));
  assert.ok(/delete item\.fetching; delete item\.fetchFailed;/.test(src), 'success clears it');
  assert.ok(/'could not load yet, will retry'/.test(src) && /'could not load this page'/.test(src));
});
test('the Focus Room cleans up a note left empty, like any new note', () => {
  assert.ok(/function openFocusRoom\(it\) \{\n  if \(it\.type === 'note' && !String\(it\.title \|\| ''\)\.trim\(\) && !String\(it\.text \|\| ''\)\.trim\(\) && !it\.image\) blankNote = it;/.test(read('renderer/extras.js')));
});
test('empty Pinned, Trash and search results say so', () => {
  const src = read('renderer/app.js'), css = read('renderer/style.css');
  for (const t of ['Nothing pinned yet', 'The Trash is empty.', 'Nothing matches that']) assert.ok(src.includes(t), t);
  assert.ok(/paginate\(shown, grid\)/.test(src) && /\.view-empty\{[^}]*column-span:all/.test(css));
});
test('a skipped card-open transition is not an unhandled error', () => {
  const src = read('renderer/app.js');
  assert.strictEqual((src.match(/\.finished\.catch\(\(\) => \{\}\)\.finally/g) || []).length, 2);
  assert.ok(!/\.finished\.finally/.test(src));
});

// ---- pictures that are small as files but huge once opened ----
const { Media, imageSize, tooBig, MAX_PIXELS, TOO_BIG_SVG } = require('../media');
const { scan } = require('../importers');
const png = (w, h) => { const b = Buffer.alloc(33); Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b); b.writeUInt32BE(13, 8); b.write('IHDR', 12, 'latin1'); b.writeUInt32BE(w, 16); b.writeUInt32BE(h, 20); return b; };
const gif = (w, h) => { const b = Buffer.alloc(20); b.write('GIF89a', 0, 'latin1'); b.writeUInt16LE(w, 6); b.writeUInt16LE(h, 8); return b; };
const bmp = (w, h) => { const b = Buffer.alloc(40); b[0] = 0x42; b[1] = 0x4d; b.writeInt32LE(w, 18); b.writeInt32LE(-h, 22); return b; }; // negative height = top-down bitmap
const jpeg = (w, h) => { const b = Buffer.alloc(40); Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0, 4, 0, 0, 0xff, 0xc0, 0, 17, 8]).copy(b); b.writeUInt16BE(h, 13); b.writeUInt16BE(w, 15); return b; };
const webpX = (w, h) => { const b = Buffer.alloc(40); b.write('RIFF', 0, 'latin1'); b.write('WEBP', 8, 'latin1'); b.write('VP8X', 12, 'latin1'); b.writeUIntLE(w - 1, 24, 3); b.writeUIntLE(h - 1, 27, 3); return b; };
const webpL = (w, h) => { const b = Buffer.alloc(40); b.write('RIFF', 0, 'latin1'); b.write('WEBP', 8, 'latin1'); b.write('VP8L', 12, 'latin1'); b.writeUInt32LE((w - 1) | ((h - 1) << 14), 21); return b; };

test('picture size is read from the header for every common format', () => {
  assert.deepStrictEqual(imageSize(png(16000, 9000)), { w: 16000, h: 9000 });
  assert.deepStrictEqual(imageSize(gif(640, 480)), { w: 640, h: 480 });
  assert.deepStrictEqual(imageSize(bmp(300, 200)), { w: 300, h: 200 });
  assert.deepStrictEqual(imageSize(jpeg(8000, 6000)), { w: 8000, h: 6000 });
  assert.deepStrictEqual(imageSize(webpX(5000, 4000)), { w: 5000, h: 4000 });
  assert.deepStrictEqual(imageSize(webpL(1234, 777)), { w: 1234, h: 777 });
});
test('a JPEG whose frame header comes after other segments is still measured', () => {
  const b = Buffer.alloc(80); Buffer.from([0xff, 0xd8, 0xff, 0xe1, 0, 10, 1, 2, 3, 4, 5, 6, 7, 8, 0xff, 0xc2, 0, 17, 8]).copy(b); b.writeUInt16BE(300, 19); b.writeUInt16BE(400, 21); // the frame header starts at byte 14: height at +5, width at +7
  assert.deepStrictEqual(imageSize(b), { w: 400, h: 300 });
});
test('unknown, cut-off and random bytes give no size, and are allowed through', () => {
  for (const b of [Buffer.alloc(0), Buffer.from('hello'), Buffer.alloc(5000, 7), png(1, 1).subarray(0, 18), Buffer.from([0xff, 0xd8])]) assert.strictEqual(imageSize(b), null);
  assert.strictEqual(tooBig(Buffer.alloc(5000, 7)), null);
});
test('the limit is 150 megapixels: a 12,000 x 12,000 picture passes, 16,000 x 16,000 does not', () => {
  assert.strictEqual(MAX_PIXELS, 150e6);
  assert.strictEqual(tooBig(png(12000, 12000)), null);
  assert.deepStrictEqual(tooBig(png(16000, 16000)), { w: 16000, h: 16000 });
  assert.ok(tooBig(jpeg(20000, 20000)) && tooBig(webpX(16384, 16384)) && tooBig(bmp(40000, 40000)));
});
test('the media store refuses a picture bomb, keeps everything else, and never refuses a PDF', () => {
  const m = new Media(tmp());
  assert.throws(() => m.put(png(16000, 16000), 'png'), (e) => e.tooBig && /16000 x 16000/.test(e.message));
  assert.strictEqual(m.names().length, 0, 'nothing was written');
  assert.ok(m.put(png(4000, 3000), 'png').startsWith('mind-media://f/'));
  assert.ok(m.put(Buffer.from('%PDF-1.4 ' + 'x'.repeat(100)), 'pdf').endsWith('.pdf'));
  assert.strictEqual(m.putDataUrl('data:image/png;base64,' + png(16000, 16000).toString('base64')), null, 'the data URL path returns null, as for any picture it cannot store');
});
test('a folder import skips a picture bomb with a reason and still imports the others', () => {
  const dir = tmp(), m = new Media(tmp());
  fs.writeFileSync(path.join(dir, 'bomb.png'), png(16000, 16000)); fs.writeFileSync(path.join(dir, 'fine.png'), png(800, 600));
  const r = scan([dir], m);
  assert.strictEqual(r.images.length, 1); assert.strictEqual(r.images[0].title, 'fine');
  assert.ok(r.skipped.some((s) => s.name === 'bomb.png' && /16000 x 16000/.test(s.why)));
});
test('saving a picture the store refused tells the person instead of keeping it inline', () => {
  const app = read('renderer/app.js'), cards = read('renderer/cards.js');
  assert.ok(/const url = await window\.mind\.storeImage\(data\);[^\n]*\n  if \(!url\) return toast\('That picture could not be saved\./.test(app));
  assert.ok(!/storeImage\(data\)\) \|\| data/.test(app), 'no more falling back to the raw data URL');
  assert.ok(/if \(!url\) return toast\('That picture could not be saved\./.test(cards));
  assert.ok(/catch \(e\) \{ return e && e\.tooBig \? '' : url; \}/.test(read('main.js')), 'a web page naming a huge picture is saved without it');
});
test('a window whose page is killed is brought back, not left blank, and a crash loop stops', () => {
  const src = read('main.js');
  const m = /win\.webContents\.on\('render-process-gone', \(_e, d\) => \{[\s\S]*?crashes\.length > 3[\s\S]*?win\.webContents\.reload\(\);\s*\}\);/.exec(src);
  assert.ok(m, 'handler present with a loop guard and a reload');
  assert.ok(/d\.reason === 'clean-exit' \|\| win\.isDestroyed\(\)\) return;/.test(src), 'a normal close is not treated as a crash');
});

test('a picture that is already stored but too large is found by name, and anything else is left alone', () => {
  const dir = tmp(), m = new Media(dir);
  fs.writeFileSync(path.join(dir, 'bomb.png'), png(16000, 16000)); fs.writeFileSync(path.join(dir, 'ok.png'), png(3000, 2000));
  fs.writeFileSync(path.join(dir, 'doc.pdf'), '%PDF-1.4'); fs.writeFileSync(path.join(dir, 'pic.svg'), '<svg/>');
  assert.deepStrictEqual(m.oversize('bomb.png'), { w: 16000, h: 16000 });
  for (const n of ['ok.png', 'doc.pdf', 'pic.svg', 'missing.png', '../../etc/passwd']) assert.strictEqual(m.oversize(n), null, n);
  fs.rmSync(path.join(dir, 'bomb.png')); assert.deepStrictEqual(m.oversize('bomb.png'), { w: 16000, h: 16000 }, 'the answer is remembered: a name always means the same picture');
});
test('the placeholder for a too-large picture is a small, script-free SVG that names its size', () => {
  const svg = TOO_BIG_SVG({ w: 16000, h: 12000 });
  assert.ok(svg.startsWith('<svg ') && svg.length < 1200 && /16000 x 12000 pixels/.test(svg) && !/<script|onload|href=/i.test(svg));
});
test('the picture protocol and text recognition never hand a too-large picture to the window or the reader', () => {
  const src = read('main.js');
  assert.ok(/const big = media\.oversize\(path\.basename\(file\)\);[^\n]*\n\s*if \(big\) return new Response\(TOO_BIG_SVG\(big\), \{ headers: \{ \.\.\.SAFE, 'content-type': 'image\/svg\+xml'/.test(src));
  assert.ok(/\|\| media\.oversize\(path\.basename\(file\)\)\) return \{ ok: false \};/.test(src), 'ocr:run skips it');
  assert.ok(/const \{ Media, EXT, MIME, TOO_BIG_SVG \} = require\('\.\/media'\);/.test(src));
});
