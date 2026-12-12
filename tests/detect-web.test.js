const test = require('node:test');
const assert = require('node:assert');
const w = require('../detect-web');

test('video hosts: real videos are found, site pages are not', () => {
  const v = (u) => w.videoFromUrl(u);
  assert.strictEqual(v('https://twitch.tv/downloads'), null);
  assert.strictEqual(v('https://dailymotion.com/about'), null);
  assert.strictEqual(v('https://streamable.com/pricing'), null);
  assert.deepStrictEqual(v('https://twitch.tv/videos/123'), { provider: 'Twitch', id: '123' });
  assert.deepStrictEqual(v('https://twitch.tv/shroud'), { provider: 'Twitch', id: 'shroud' });
  assert.deepStrictEqual(v('https://www.dailymotion.com/video/x8abc'), { provider: 'Dailymotion', id: 'x8abc' });
  assert.deepStrictEqual(v('https://streamable.com/abc12'), { provider: 'Streamable', id: 'abc12' });
  assert.deepStrictEqual(v('https://vm.tiktok.com/ZMabcdef/'), { provider: 'TikTok', id: 'ZMabcdef' });
  assert.deepStrictEqual(v('https://youtube-nocookie.com/embed/dQw4w9WgXcQ'), { provider: 'YouTube', id: 'dQw4w9WgXcQ' });
  assert.deepStrictEqual(v('https://youtu.be/dQw4w9WgXcQ'), { provider: 'YouTube', id: 'dQw4w9WgXcQ' });
  assert.strictEqual(v('https://www.youtube.com/@somechannel'), null);
});
test('prices: European and US formats', () => {
  const p = w.parseAmount;
  assert.strictEqual(p('1.299,00'), 1299); assert.strictEqual(p('1,299.00'), 1299); assert.strictEqual(p('1299.5'), 1299.5);
  assert.strictEqual(p('12,50'), 12.5); assert.strictEqual(p('1,299'), 1299); assert.strictEqual(p('€ 49,99'), 49.99); assert.ok(Number.isNaN(p('abc')));
});
test('durations include weeks and days', () => {
  assert.strictEqual(w.isoDuration('P1W'), 604800); assert.strictEqual(w.isoDuration('PT1H4M13S'), 3853);
  assert.strictEqual(w.isoDuration('P1DT2H'), 93600); assert.strictEqual(w.isoDuration('P'), null);
});
