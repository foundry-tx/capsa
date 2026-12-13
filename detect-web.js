// Detectors that read a fetched web page: videos, prices, authors, recipes. Pure functions, no network.
const { decode, meta, ldBlocks } = require('./html-meta');

// "PT1H4M13S" -> seconds
function isoDuration(s) {
  const m = /^P(?:(\d+)Y)?(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?)?$/i.exec(String(s || '').trim());
  if (!m) return null;
  const secs = (+m[1] || 0) * 31536000 + (+m[2] || 0) * 604800 + (+m[3] || 0) * 86400 + (+m[4] || 0) * 3600 + (+m[5] || 0) * 60 + Math.round(+m[6] || 0);
  return secs > 0 ? secs : null;
}

const VIDEO_FILE = /\.(mp4|webm|mov|m4v|mkv|avi|m3u8|mpd)(\?|#|$)/i;

// Pages of these services that are the site itself, not a video (so "twitch.tv/downloads" is never saved as a video).
const RESERVED = new Set(['about', 'pricing', 'downloads', 'download', 'directory', 'jobs', 'turbo', 'store', 'settings', 'login', 'signup', 'help', 'support',
  'terms', 'privacy', 'contact', 'blog', 'press', 'careers', 'legal', 'search', 'explore', 'upload', 'features', 'enterprise', 'security', 'status', 'p', 'subscriptions',
  'popular', 'trending', 'videos', 'categories', 'partners', 'brand', 'team', 'teams', 'cookies', 'dmca', 'tos', 'faq', 'home', 'discover', 'games', 'music', 'shop']);

// Which video service a URL belongs to, and the video's id.
function videoFromUrl(url) {
  let u; try { u = new URL(url); } catch { return null; }
  const host = u.hostname.replace(/^www\./, '').replace(/^m\./, '').toLowerCase(), p = u.pathname;
  let m;
  if (host === 'youtu.be') return (m = /^\/([\w-]{6,})/.exec(p)) ? { provider: 'YouTube', id: m[1] } : null;
  if (/(^|\.)youtube(-nocookie)?\.com$/.test(host)) {
    if (p === '/watch' && u.searchParams.get('v')) return { provider: 'YouTube', id: u.searchParams.get('v') };
    if ((m = /^\/(?:shorts|embed|live|v)\/([\w-]{6,})/.exec(p))) return { provider: 'YouTube', id: m[1] };
    return null; // channel / playlist / home pages are not a single video
  }
  if (host === 'vimeo.com' || host === 'player.vimeo.com') return (m = /\/(\d{5,})/.exec(p)) ? { provider: 'Vimeo', id: m[1] } : null;
  if (host === 'twitch.tv' || host === 'clips.twitch.tv') {
    if ((m = /\/(?:videos|clip)\/([\w-]+)/.exec(p))) return { provider: 'Twitch', id: m[1] };
    if (host === 'clips.twitch.tv' && (m = /^\/([\w-]+)$/.exec(p))) return { provider: 'Twitch', id: m[1] };
    return (m = /^\/([\w]+)\/?$/.exec(p)) && !RESERVED.has(m[1].toLowerCase()) ? { provider: 'Twitch', id: m[1] } : null; // a channel page (live stream)
  }
  if (host === 'tiktok.com' || host === 'vm.tiktok.com' || host === 'vt.tiktok.com') {
    if ((m = /\/video\/(\d+)/.exec(p))) return { provider: 'TikTok', id: m[1] };
    return host !== 'tiktok.com' && (m = /^\/([\w-]{5,})\/?$/.exec(p)) ? { provider: 'TikTok', id: m[1] } : null; // short share links
  }
  if (host === 'dailymotion.com' || host === 'dai.ly') {
    if (host === 'dailymotion.com') return (m = /^\/(?:embed\/)?video\/([a-z0-9]+)/i.exec(p)) ? { provider: 'Dailymotion', id: m[1] } : null;
    return (m = /^\/([a-z0-9]{5,})\/?$/i.exec(p)) ? { provider: 'Dailymotion', id: m[1] } : null;
  }
  if (host === 'loom.com') return (m = /\/(?:share|embed)\/([\w]+)/.exec(p)) ? { provider: 'Loom', id: m[1] } : null;
  if (host === 'bilibili.com') return (m = /\/video\/(BV[\w]+)/.exec(p)) ? { provider: 'Bilibili', id: m[1] } : null;
  if (host === 'instagram.com') return (m = /\/(?:reel|reels|tv)\/([\w-]+)/.exec(p)) ? { provider: 'Instagram', id: m[1] } : null;
  if (host === 'facebook.com' || host === 'fb.watch') return /\/(watch|videos|reel)/.test(p) || host === 'fb.watch' ? { provider: 'Facebook', id: p.split('/').filter(Boolean).pop() || '' } : null;
  if (host === 'streamable.com') return (m = /^\/(?:e\/)?(\w+)\/?$/.exec(p)) && !RESERVED.has(m[1].toLowerCase()) && /\d|^[a-z0-9]{4,8}$/i.test(m[1]) && m[1].length <= 8 ? { provider: 'Streamable', id: m[1] } : null;
  if (host === 'ted.com') return /^\/talks\//.test(p) ? { provider: 'TED', id: p.split('/').pop() } : null;
  if (VIDEO_FILE.test(p)) return { provider: 'Video file', id: p.split('/').pop() };
  return null;
}

// JSON-LD blocks (how most sites describe videos, products, articles and recipes to search engines)
function parseLd(html) {
  const out = { video: null, product: null, article: null, recipe: null, book: null, movie: null, episode: null, game: null, home: null, code: null };
  const blocks = ldBlocks(html).map((b) => [null, b]);
  const visit = (o) => {
    if (!o || typeof o !== 'object') return;
    if (Array.isArray(o)) return o.forEach(visit);
    const types = [].concat(o['@type'] || []).map(String);
    if (types.includes('VideoObject')) out.video ||= o;
    if (types.includes('Product')) out.product ||= o;
    if (types.some((t) => /^(News|Blog|Scholarly|Tech)?Article$|^BlogPosting$/.test(t))) out.article ||= o;
    if (types.includes('Recipe')) out.recipe ||= o;
    if (types.includes('Book')) out.book ||= o;
    if (types.includes('Movie')) out.movie ||= o;
    if (types.some((t) => t === 'TVEpisode' || t === 'TVSeries' || t === 'Episode')) out.episode ||= o;
    if (types.includes('VideoGame')) out.game ||= o;
    if (types.some((t) => /^(Residence|SingleFamilyResidence|House|Apartment|Accommodation|RealEstateListing)$/.test(t))) out.home ||= o;
    if (types.includes('SoftwareSourceCode')) out.code ||= o;
    if (o['@graph']) visit(o['@graph']);
  };
  blocks.forEach((b) => { try { visit(JSON.parse(b[1].trim())); } catch { /* malformed block: ignore */ } });
  return out;
}

const personName = (a) => (Array.isArray(a) ? personName(a[0]) : a && typeof a === 'object' ? a.name || '' : String(a || ''));

function parseVideo(html, url, ld = parseLd(html)) {
  const fromUrl = videoFromUrl(url);
  const ogType = meta(html, 'og:type').toLowerCase();
  const ogVideo = meta(html, 'og:video', 'og:video:url', 'og:video:secure_url', 'twitter:player', 'twitter:player:stream');
  const hasTag = /<video[\s>]/i.test(html);
  const v = ld.video;
  if (!fromUrl && !ogVideo && !v && !/^video/.test(ogType) && !hasTag) return null;
  const durationAttr = meta(html, 'og:video:duration', 'video:duration');
  const duration = (v && isoDuration(v.duration)) || (durationAttr && +durationAttr > 0 ? Math.round(+durationAttr) : null) || isoDuration(meta(html, 'duration'));
  const thumb = (v && [].concat(v.thumbnailUrl || [])[0]) || '';
  return {
    provider: fromUrl?.provider || (ogVideo ? 'Video' : v ? 'Video' : 'Video'),
    id: fromUrl?.id || '',
    duration,
    author: personName(v?.author) || meta(html, 'og:video:director', 'author') || '',
    published: (v && v.uploadDate) || meta(html, 'video:release_date', 'uploadDate') || '',
    thumb: typeof thumb === 'string' ? thumb : '',
  };
}

// "1.299,00" (European), "1,299.00" (US), "1299.5", "12,50" -> a number
function parseAmount(raw) {
  if (typeof raw === 'number') return raw;
  const s = String(raw == null ? '' : raw).replace(/[^\d.,]/g, '');
  if (!s) return NaN;
  const dot = s.lastIndexOf('.'), com = s.lastIndexOf(',');
  let t;
  if (dot !== -1 && com !== -1) t = dot > com ? s.replace(/,/g, '') : s.replace(/\./g, '').replace(',', '.'); // the later one is the decimal mark
  else if (com !== -1) t = /,\d{1,2}$/.test(s) && s.indexOf(',') === com ? s.replace(',', '.') : s.replace(/,/g, '');
  else if ((s.match(/\./g) || []).length > 1) t = s.replace(/\./g, '');
  else t = s;
  return parseFloat(t);
}

// Price from product metadata (no guessing from page text, which is too error-prone)
function parsePrice(html, ld = parseLd(html)) {
  let amount = meta(html, 'product:price:amount', 'og:price:amount', 'price'), currency = meta(html, 'product:price:currency', 'og:price:currency', 'priceCurrency');
  const offers = ld.product && [].concat(ld.product.offers || [])[0];
  if (!amount && offers) { amount = offers.price ?? offers.lowPrice ?? (offers.priceSpecification && offers.priceSpecification.price); currency = currency || offers.priceCurrency || (offers.priceSpecification && offers.priceSpecification.priceCurrency); }
  const n = parseAmount(amount);
  return Number.isFinite(n) && n > 0 ? { amount: n, currency: /^[A-Za-z]{3}$/.test(currency || '') ? currency.toUpperCase() : '' } : null;
}

function parseAuthorDate(html, ld = parseLd(html)) {
  const a = ld.article || {};
  return {
    author: personName(a.author) || meta(html, 'article:author', 'author', 'og:article:author'),
    published: a.datePublished || meta(html, 'article:published_time', 'datePublished', 'og:article:published_time'),
  };
}

const readingMinutes = (text) => { const w = (String(text).match(/\S+/g) || []).length; return w >= 150 ? Math.max(1, Math.round(w / 220)) : null; };

/* ---------- typed details (the "main entity" of a page) ----------
   Read only from the page's own structured data (schema.org JSON-LD), never guessed from free text. Every value is a short
   plain string or number, so it can be stored and shown as text without any HTML. */
const clip = (s, n = 300) => String(s ?? '').replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const listOf = (v) => [].concat(v ?? []).filter((x) => x != null && x !== '');
const nameOf = (v) => clip(listOf(v).map((x) => (typeof x === 'object' ? x.name || '' : x)).filter(Boolean).join(', '), 200);
const numOf = (v) => { const n = parseAmount(typeof v === 'object' && v ? v.value ?? v['@value'] : v); return Number.isFinite(n) ? n : null; };
const minutesOf = (v) => { const s = isoDuration(v); return s ? Math.round(s / 60) : null; };
const ratingOf = (r) => { if (!r || typeof r !== 'object') return null; const v = numOf(r.ratingValue), n = numOf(r.ratingCount ?? r.reviewCount); return v ? { value: +v.toFixed(1), best: numOf(r.bestRating) || 5, count: n ? Math.round(n) : null } : null; };
const yearOf = (d) => { const m = String(d || '').match(/\b(1[89]\d\d|2\d\d\d)\b/); return m ? +m[1] : null; };
const drop = (o) => { for (const k of Object.keys(o)) if (o[k] == null || o[k] === '' || (Array.isArray(o[k]) && !o[k].length)) delete o[k]; return o; };
function stepsOf(v) { // recipe instructions: a string, a list of strings, HowToStep objects, or HowToSection groups
  const out = [];
  const walk = (x) => { if (out.length >= 60 || x == null) return; if (typeof x === 'string') { x.split(/\n+|(?<=\.)\s+(?=\d+[.)]\s)/).forEach((s) => { const t = clip(s, 600); if (t) out.push(t); }); return; }
    if (Array.isArray(x)) return x.forEach(walk); if (typeof x === 'object') { if (x.itemListElement) return walk(x.itemListElement); walk(x.text || x.name || ''); } };
  walk(v); return out.slice(0, 60);
}
function offerOf(o) {
  const off = listOf(o && o.offers)[0]; if (!off || typeof off !== 'object') return {};
  const amount = numOf(off.price ?? off.lowPrice ?? (off.priceSpecification && off.priceSpecification.price));
  const cur = off.priceCurrency || (off.priceSpecification && off.priceSpecification.priceCurrency) || '';
  return { price: amount && amount > 0 ? amount : null, currency: /^[A-Za-z]{3}$/.test(cur) ? cur.toUpperCase() : '', availability: clip(String(off.availability || '').split('/').pop(), 40) };
}
function repoFromUrl(url) { // github.com/owner/name, gitlab.com/owner/name, codeberg.org/owner/name
  try { const u = new URL(url), host = u.hostname.replace(/^www\./, ''); if (!/^(github\.com|gitlab\.com|codeberg\.org)$/.test(host)) return null;
    const [owner, name] = u.pathname.split('/').filter(Boolean); const bad = /^(orgs|topics|settings|search|explore|marketplace|features|login|about|sponsors|collections|trending|users|groups|dashboard)$/i;
    return owner && name && !bad.test(owner) ? { host, owner, name: name.replace(/\.git$/, '') } : null; } catch { return null; }
}
const arxivId = (url) => { try { const u = new URL(url); if (!/(^|\.)arxiv\.org$/.test(u.hostname)) return null; const m = u.pathname.match(/^\/(?:abs|pdf|html)\/([a-z-]+\/\d{7}|\d{4}\.\d{4,5})(v\d+)?/i); return m ? m[1] + (m[2] || '') : null; } catch { return null; } };

function parseEntity(html, url, ld = parseLd(html)) {
  if (ld.recipe) { const r = ld.recipe; return drop({ '@type': 'Recipe', ingredients: listOf(r.recipeIngredient || r.ingredients).map((s) => clip(s, 200).replace(/\b\d+\.\d{3,}\b/g, (n) => String(+(+n).toFixed(2)))).filter(Boolean).slice(0, 80), steps: stepsOf(r.recipeInstructions),
    prep: minutesOf(r.prepTime), cook: minutesOf(r.cookTime), total: minutesOf(r.totalTime), yield: clip(listOf(r.recipeYield)[0], 60), author: nameOf(r.author), rating: ratingOf(r.aggregateRating), calories: clip(r.nutrition && r.nutrition.calories, 40) }); }
  if (ld.book) { const b = ld.book; const ed = listOf(b.workExample)[0] || {}; return drop({ '@type': 'Book', author: nameOf(b.author), publisher: nameOf(b.publisher || ed.publisher), pages: numOf(b.numberOfPages || ed.numberOfPages),
    isbn: clip(b.isbn || ed.isbn, 20), year: yearOf(b.datePublished || ed.datePublished), rating: ratingOf(b.aggregateRating), description: clip(b.description, 1200), ...offerOf(b) }); }
  if (ld.movie) { const m = ld.movie; return drop({ '@type': 'Movie', director: nameOf(m.director), cast: nameOf(listOf(m.actor).slice(0, 5)), year: yearOf(m.datePublished || m.dateCreated), minutes: minutesOf(m.duration), genre: nameOf(m.genre), rating: ratingOf(m.aggregateRating), description: clip(m.description, 1200) }); }
  if (ld.episode) { const e = ld.episode; return drop({ '@type': 'TVEpisode', series: nameOf(e.partOfSeries), season: numOf(e.partOfSeason && e.partOfSeason.seasonNumber), episode: numOf(e.episodeNumber), year: yearOf(e.datePublished), rating: ratingOf(e.aggregateRating), description: clip(e.description, 1200) }); }
  if (ld.game) { const g = ld.game; return drop({ '@type': 'VideoGame', developer: nameOf(g.author || g.creator || g.publisher), platforms: nameOf(g.gamePlatform), genre: nameOf(g.genre), year: yearOf(g.datePublished), rating: ratingOf(g.aggregateRating), ...offerOf(g) }); }
  if (ld.home) { const h = ld.home, place = h.about || h.mainEntity || h; const addr = place.address || {};
    return drop({ '@type': 'Property', beds: numOf(place.numberOfBedrooms ?? place.numberOfRooms), baths: numOf(place.numberOfBathroomsTotal ?? place.numberOfFullBathrooms), area: clip(place.floorSize && (numOf(place.floorSize) + ' ' + (place.floorSize.unitText || place.floorSize.unitCode || '')).trim(), 40),
      address: clip(typeof addr === 'string' ? addr : [addr.streetAddress, addr.addressLocality, addr.addressRegion].filter(Boolean).join(', '), 200), ...offerOf(h) }); }
  if (ld.product) { const p = ld.product; return drop({ '@type': 'Product', brand: nameOf(p.brand || p.manufacturer), sku: clip(p.sku || p.gtin13 || p.gtin, 40), rating: ratingOf(p.aggregateRating), ...offerOf(p) }); }
  const repo = repoFromUrl(url); if (repo) return { '@type': 'Repository', host: repo.host, owner: repo.owner, name: repo.name };
  const ax = arxivId(url); if (ax) return drop({ '@type': 'Paper', arxiv: ax, authors: clip(meta(html, 'citation_author') ? [...String(html).matchAll(/<meta[^>]+name=["']citation_author["'][^>]+content=["']([^"']+)/gi)].map((m) => m[1]).slice(0, 12).join(', ') : '', 400), year: yearOf(meta(html, 'citation_date', 'citation_publication_date')) });
  return null;
}

module.exports = { parseEntity, repoFromUrl, arxivId, stepsOf, decode, parseAmount, meta, isoDuration, videoFromUrl, parseLd, parseVideo, parsePrice, parseAuthorDate, readingMinutes, VIDEO_FILE };
