const test = require('node:test');
const assert = require('node:assert');
const { parseEntity, repoFromUrl, arxivId, stepsOf } = require('../detect-web');

const page = (ld, extra = '') => `<html><head><script type="application/ld+json">${JSON.stringify(ld)}</script>${extra}</head><body></body></html>`;

test('recipe: ingredients, steps (strings, HowToStep and HowToSection), times, yield and rating', () => {
  const e = parseEntity(page({ '@context': 'https://schema.org', '@graph': [{ '@type': 'WebPage' }, {
    '@type': 'Recipe', name: 'Bread', recipeIngredient: ['500 g flour', '<b>10 g</b> salt', ''], prepTime: 'PT15M', cookTime: 'PT40M', recipeYield: ['4', '4 loaves'],
    recipeInstructions: [{ '@type': 'HowToSection', name: 'Dough', itemListElement: [{ '@type': 'HowToStep', text: 'Mix.' }, { '@type': 'HowToStep', text: 'Knead 10 min.' }] }, 'Bake.'],
    aggregateRating: { ratingValue: '4.67', ratingCount: '1,234' }, author: { '@type': 'Person', name: 'Sam' } }] }), 'https://e.com/bread');
  assert.equal(e['@type'], 'Recipe');
  assert.deepEqual(e.ingredients, ['500 g flour', '10 g salt']);
  assert.deepEqual(e.steps, ['Mix.', 'Knead 10 min.', 'Bake.']);
  assert.equal(e.prep, 15); assert.equal(e.cook, 40); assert.equal(e.yield, '4'); assert.equal(e.author, 'Sam');
  assert.deepEqual(e.rating, { value: 4.7, best: 5, count: 1234 });
});

test('recipe instructions given as one block of text are split into steps', () => {
  assert.deepEqual(stepsOf('Preheat the oven.\nMix everything.\n\nBake 20 minutes.'), ['Preheat the oven.', 'Mix everything.', 'Bake 20 minutes.']);
});

test('book, movie, episode, game and property', () => {
  const b = parseEntity(page({ '@type': 'Book', author: [{ name: 'A' }, { name: 'B' }], numberOfPages: '320', isbn: '9780000000000', datePublished: '2019-05-01', publisher: { name: 'Pub' } }), 'https://e.com/b');
  assert.deepEqual([b['@type'], b.author, b.pages, b.year, b.publisher], ['Book', 'A, B', 320, 2019, 'Pub']);
  const m = parseEntity(page({ '@type': 'Movie', director: { name: 'D' }, duration: 'PT2H12M', datePublished: '2010', actor: [{ name: 'X' }, { name: 'Y' }] }), 'https://e.com/m');
  assert.deepEqual([m.director, m.minutes, m.year, m.cast], ['D', 132, 2010, 'X, Y']);
  const ep = parseEntity(page({ '@type': 'TVEpisode', partOfSeries: { name: 'Show' }, partOfSeason: { seasonNumber: 2 }, episodeNumber: 5 }), 'https://e.com/e');
  assert.deepEqual([ep.series, ep.season, ep.episode], ['Show', 2, 5]);
  const g = parseEntity(page({ '@type': 'VideoGame', gamePlatform: ['PC', 'Switch'], offers: { price: '19.99', priceCurrency: 'usd' } }), 'https://e.com/g');
  assert.deepEqual([g.platforms, g.price, g.currency], ['PC, Switch', 19.99, 'USD']);
  const h = parseEntity(page({ '@type': 'SingleFamilyResidence', numberOfBedrooms: 3, numberOfBathroomsTotal: 2, floorSize: { value: 120, unitText: 'm²' }, address: { streetAddress: '1 Main St', addressLocality: 'Town' } }), 'https://e.com/h');
  assert.deepEqual([h['@type'], h.beds, h.baths, h.area, h.address], ['Property', 3, 2, '120 m²', '1 Main St, Town']);
});

test('product with a European price; a page with no structured data gives nothing', () => {
  const p = parseEntity(page({ '@type': 'Product', brand: { name: 'Acme' }, offers: [{ price: '1.299,00', priceCurrency: 'EUR', availability: 'https://schema.org/InStock' }] }), 'https://shop.example/p');
  assert.deepEqual([p.brand, p.price, p.currency, p.availability], ['Acme', 1299, 'EUR', 'InStock']);
  assert.equal(parseEntity('<html><body>Hello</body></html>', 'https://e.com/'), null);
  assert.equal(parseEntity(page('not json at all'), 'https://e.com/'), null);
});

test('code repositories and arXiv papers are recognised from the address', () => {
  assert.deepEqual(repoFromUrl('https://github.com/evanw/thumbhash'), { host: 'github.com', owner: 'evanw', name: 'thumbhash' });
  assert.deepEqual(repoFromUrl('https://codeberg.org/forgejo/forgejo.git'), { host: 'codeberg.org', owner: 'forgejo', name: 'forgejo' });
  assert.equal(repoFromUrl('https://github.com/topics/rust'), null);
  assert.equal(repoFromUrl('https://github.com/evanw'), null);
  assert.equal(arxivId('https://arxiv.org/abs/2401.12345v2'), '2401.12345v2');
  assert.equal(arxivId('https://arxiv.org/pdf/hep-th/9901001'), 'hep-th/9901001');
  assert.equal(arxivId('https://example.com/abs/2401.12345'), null);
  const paper = parseEntity(`<meta name="citation_author" content="Ada L"><meta name="citation_author" content="Alan T"><meta name="citation_date" content="2024/01/22">`, 'https://arxiv.org/abs/2401.12345');
  assert.deepEqual([paper['@type'], paper.arxiv, paper.authors, paper.year], ['Paper', '2401.12345', 'Ada L, Alan T', 2024]);
});

test('page markup inside values is reduced to plain text, and long values are cut', () => {
  const e = parseEntity(page({ '@type': 'Book', description: '<img src=x onerror=alert(1)>Great ' + 'x'.repeat(5000) }), 'https://e.com/');
  assert.ok(!e.description.includes('<')); assert.ok(e.description.length <= 1200);
});
