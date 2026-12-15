// Problems found in the second, harsher review. Each test is named after what went wrong for the user.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const tmp = require('./helpers/tmp');
const { Store } = require('../store');
const { Media } = require('../media');
const { sanitizeItem } = require('../sanitize');
const { decodeHtml, titleOf } = require('../html-meta');
const { privateHost, checkUrl } = require('../netguard');

const item = (i, extra = {}) => ({ id: 'i' + i, type: 'note', created: 1700000000000 + i, updated: 1700000000000 + i, title: 't' + i, text: 'x', tags: [], ...extra });
const opts = { httpUrl: (u) => /^https?:/.test(u), isLocalVideo: () => false, remoteImages: true };

test('long notes, PDFs and scanned text are not cut off when the library is loaded', () => {
  const big = 'a'.repeat(5e6), words = 'word '.repeat(2e6);
  assert.strictEqual(sanitizeItem(item(1, { text: big }), opts).text.length, 5e6);
  assert.strictEqual(sanitizeItem(item(2, { type: 'pdf', pdfText: words }), opts).pdfText.length, words.length);
  assert.strictEqual(sanitizeItem(item(3, { ocr: 'z'.repeat(2e6) }), opts).ocr.length, 2e6);
});
test('a collection with missing fields no longer makes the whole save fail', () => {
  const s = new Store(tmp(), null, null);
  s.write({ upsert: [item(1)], spaces: [{ id: 's1' }, { id: 's2', name: 'ok', rule: 'r' }, null, { name: 'no id' }] });
  assert.strictEqual(s.load().items.length, 1); assert.deepStrictEqual(s.load().spaces.map((x) => x.id), ['s1', 's2']); s.close();
});
test('one item that cannot be stored does not stop the others being saved', () => {
  const s = new Store(tmp(), null, null); const cyc = item(2); cyc.self = cyc; // cannot be turned into JSON
  s.write({ upsert: [item(1), cyc, item(3)] });
  assert.deepStrictEqual(s.load().items.map((i) => i.id).sort(), ['i1', 'i3']); assert.strictEqual(s.skipped, 1); s.close();
});
test('a library file that is only locked or unreadable is never swapped for an older copy', { skip: process.platform === 'win32' || (process.getuid && process.getuid() === 0) } /* Windows ignores Unix file permissions */, () => {
  const dir = tmp(); let s = new Store(dir, null, null); s.write({ upsert: [item(1), item(2), item(3)] }); s.backup({ force: true }); s.write({ upsert: [item(4)] }); s.close();
  const f = path.join(dir, 'capsa.db'); fs.chmodSync(f, 0o000);
  try { assert.throws(() => new Store(dir, null, null)); } finally { fs.chmodSync(f, 0o644); }
  assert.ok(fs.existsSync(f)); assert.ok(!fs.readdirSync(dir).some((n) => n.includes('damaged')), 'nothing was moved aside');
  const again = new Store(dir, null, null); assert.strictEqual(again.load().items.length, 4, 'the newest edit is still there'); assert.ok(!again.recovered); again.close();
});
test('a truly damaged library is restored from a copy, and the app is told so', () => {
  const dir = tmp(); let s = new Store(dir, null, null); s.write({ upsert: [item(1), item(2)] }); s.backup({ force: true }); s.close();
  fs.writeFileSync(path.join(dir, 'capsa.db'), Buffer.from('not a database '.repeat(300)));
  for (const x of ['-wal', '-shm']) fs.rmSync(path.join(dir, 'capsa.db' + x), { force: true });
  s = new Store(dir, null, null);
  assert.strictEqual(s.load().items.length, 2); assert.ok(s.recovered && s.recovered.from, 'recovered is reported');
  assert.ok(fs.existsSync(s.recovered.damagedCopy), 'and the damaged file is kept'); s.close();
});
test('saving a picture again repairs a half-written file instead of trusting its name', () => {
  const m = new Media(tmp()); const buf = Buffer.alloc(5000, 7); const u = m.put(buf, 'png'); const f = m.path(u.split('/').pop());
  fs.truncateSync(f, 100); m.put(buf, 'png'); assert.strictEqual(fs.statSync(f).size, 5000);
  assert.ok(!fs.readdirSync(m.dir).some((n) => n.endsWith('.part')), 'no temporary file is left behind');
});
test('files from a sync folder must match their name, and shortcuts are not followed', () => {
  const m = new Media(tmp()), other = tmp(); const good = Buffer.from('a real picture'), name = crypto.createHash('sha256').update(good).digest('hex').slice(0, 40) + '.png';
  fs.writeFileSync(path.join(other, name), good);
  const fakeName = 'f'.repeat(40) + '.png'; fs.writeFileSync(path.join(other, fakeName), 'something else entirely');
  try { fs.symlinkSync('/etc/hostname', path.join(other, 'link.png')); } catch { /* symlinks unavailable */ }
  m.mirrorFrom(other);
  const have = fs.readdirSync(m.dir);
  assert.ok(have.includes(name), 'a genuine file is copied'); assert.ok(!have.includes(fakeName), 'a file that is not what its name says is refused'); assert.ok(!have.includes('link.png'), 'a shortcut is refused');
});

test('pages in other character sets are read correctly', () => {
  const sjis = Buffer.concat([Buffer.from('<html><head><meta charset="Shift_JIS"><title>'), Buffer.from([0x93, 0xfa, 0x96, 0x7b, 0x8c, 0xea]), Buffer.from('</title>')]);
  assert.strictEqual(titleOf(decodeHtml(sjis, 'text/html')), '日本語');
  const koi = Buffer.from([0xf0, 0xd2, 0xc9, 0xd7, 0xc5, 0xd4]); // "Привет" in KOI8-R
  assert.strictEqual(decodeHtml(koi, 'text/html; charset=koi8-r'), 'Привет');
  assert.strictEqual(decodeHtml(Buffer.from('caf\xe9', 'latin1'), 'text/html'), 'café', 'old Western pages with no declaration');
  assert.strictEqual(decodeHtml(Buffer.from('café ☕'), 'text/html'), 'café ☕', 'ordinary UTF-8 is untouched');
  assert.strictEqual(decodeHtml(Buffer.from('x'), 'text/html; charset=no-such-set'), 'x', 'an unknown name never throws');
});

test('local network addresses are recognised however they are written', () => {
  for (const h of ['localhost', '127.0.0.1', '[::1]', '10.0.0.5', '192.168.1.1', '172.16.0.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', 'nas', 'printer.local', 'fd00::1', '::ffff:127.0.0.1', '[::ffff:7f00:1]', 'host.internal'])
    assert.ok(privateHost(h), h);
  for (const h of ['example.com', '8.8.8.8', '172.32.0.1', '2606:4700::1111', 'sub.example.co.uk']) assert.ok(!privateHost(h), h);
  for (const u of ['http://2130706433/', 'http://0x7f.1/', 'http://0177.0.0.1/', 'http://[::ffff:127.0.0.1]/']) assert.ok(privateHost(new URL(u).hostname), u);
});
test('a public-looking name that points inside the network is caught, and ordinary links are allowed', async () => {
  const lookup = async (h) => (h === 'evil.example' ? [{ address: '127.0.0.1' }] : [{ address: '93.184.216.34' }]);
  assert.strictEqual((await checkUrl('https://evil.example/x', lookup)).ok, false);
  assert.strictEqual((await checkUrl('https://example.com/x', lookup)).ok, true);
  assert.strictEqual((await checkUrl('http://127.0.0.1:8080/', lookup)).ok, false);
  assert.strictEqual((await checkUrl('file:///etc/passwd', lookup)).ok, false);
  assert.strictEqual((await checkUrl('https://nothere.invalid/', async () => { throw new Error('ENOTFOUND'); })).ok, true, 'an unknown name is left to fail by itself');
});
test('the guard is not fooled by the real network stack either', async () => {
  const srv = http.createServer((q, r) => r.end('secret')); await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  try { assert.strictEqual((await checkUrl(`http://localhost:${srv.address().port}/`)).ok, false); assert.strictEqual((await checkUrl(`http://127.0.0.1:${srv.address().port}/`)).ok, false); } finally { srv.close(); }
});
