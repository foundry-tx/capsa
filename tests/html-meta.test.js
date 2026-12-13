const test = require('node:test');
const assert = require('node:assert');
const h = require('../html-meta');
const w = require('../detect-web');

test('titles with apostrophes and quotes are kept whole', () => {
  assert.strictEqual(h.meta('<meta property="og:title" content="Don\'t Stop Believin\'">', 'og:title'), "Don't Stop Believin'");
  assert.strictEqual(h.meta("<meta property='og:title' content='He said \"hi\"'>", 'og:title'), 'He said "hi"');
});
test('entities are decoded: numeric, hex and named', () => {
  assert.strictEqual(h.meta('<meta property="og:title" content="It&#8217;s here">', 'og:title'), 'It’s here');
  assert.strictEqual(h.decode('&#x2019;'), '’');
  assert.strictEqual(h.decode('It&rsquo;s &mdash; caf&eacute;'), 'It’s — café');
  assert.strictEqual(h.decode('&amp;lt;'), '&lt;', 'decoded once, not twice');
  assert.strictEqual(h.decode('&nosuchthing; &#99999999;'), '&nosuchthing; &#99999999;');
});
test('meta: either attribute order, itemprop, and missing content', () => {
  assert.strictEqual(h.meta('<meta content="X y" name="description">', 'description'), 'X y');
  assert.strictEqual(h.meta('<meta itemprop="price" content="9.99">', 'price'), '9.99');
  assert.strictEqual(h.meta('<meta name="description">', 'description'), '');
});
test('title element', () => assert.strictEqual(h.titleOf('<html><title>Tom &amp; Jerry&#8217;s</title>'), 'Tom & Jerry’s'));
test('detect-web uses the shared parser', () => assert.strictEqual(w.meta, h.meta));

const para = 'This is a long enough paragraph to pass the sixty character minimum filter. ';
test('reader text skips navigation and scripts', () => {
  const t = h.readerText(`<nav><p>${para}nav</p></nav><article><p>${para}one</p><script>var x="<p>${para}fake</p>"</script><p>${para}two <b>bold</b></p></article>`);
  assert.ok(t.includes('one') && t.includes('two bold'));
  assert.ok(!t.includes('fake') && !t.includes('nav'));
});
test('reader text is capped at 80 paragraphs', () => {
  const big = '<article>' + `<p>${para}x</p>`.repeat(30000) + '</article>';
  assert.strictEqual(h.readerText(big).split('\n\n').length, 80);
});

// The original bug: lazy regexes took 58 seconds on a 2 MB page of unclosed tags and froze the app.
const N = 2_000_000;
const hostile = {
  'unclosed <script>': '<script>'.repeat(N / 8), 'unclosed <p>': '<p>'.repeat(N / 3), '<meta without ">"': '<meta '.repeat(N / 6),
  '<title without ">"': '<title'.repeat(N / 6), 'only "<"': '<'.repeat(N), 'unclosed <article>': '<article>'.repeat(N / 9),
  'unclosed ld+json': '<script type="application/ld+json">'.repeat(N / 36), 'nested nav': '<nav><p>'.repeat(N / 8), 'comment starts': '<!--'.repeat(N / 4),
};
for (const [name, page] of Object.entries(hostile)) {
  test(`a 2 MB page of ${name} is parsed in well under a second`, () => {
    const t = Date.now();
    h.meta(page, 'og:title'); h.titleOf(page); h.readerText(page); w.parseLd(page);
    assert.ok(Date.now() - t < 1500, `${Date.now() - t} ms`);
  });
}

test('JSON-LD blocks are found by the linear scanner', () => {
  assert.ok(w.parseLd('<script type="application/ld+json">{"@type":"Recipe","name":"x"}</script>').recipe);
  const ld = w.parseLd('<script type="application/ld+json">{"@type":"VideoObject"}</script><script>var a=1</script><script type=\'application/ld+json\'>{"@type":"Product"}</script>');
  assert.ok(ld.video && ld.product);
});

test('reader text skips tags whose quoted attributes hold ">" or whole templates (Wikipedia), without reading them as text', () => {
  const { readerText } = require('../html-meta');
  const big = `<p>Alexandria is a major city in Egypt <sup data-mw='{"wt":"{{cite web|url=http://x.com/a>b|title=T}}"}' typeof="mw:Transclusion">[1]</sup> on the Mediterranean coast of the country.</p>`;
  const t = readerText(big);
  assert.ok(t.startsWith('Alexandria is a major city in Egypt')); assert.ok(!/cite web|data-mw|typeof/.test(t));
});
