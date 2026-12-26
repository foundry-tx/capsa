/* Spotify and Apple Music links. Neither lets another app play whole songs without its own sign-in and copy protection,
   so Capsa keeps the title, artist and cover, plays the public 30-second preview, and opens the service for the rest.
   No window needed: the main process reads the answers with these, and they can be tested. */
'use strict';

const SERVICES = { spotify: 'Spotify', apple: 'Apple Music' };
const PREVIEW_URL = /^https:\/\/(p\.scdn\.co|audio-ssl\.itunes\.apple\.com)\//; // the only places a preview may come from

// { service, kind: 'track' | 'album' | 'playlist', id, country } for a link Capsa can read, else null.
function musicLink(url) {
  let u; try { u = new URL(String(url)); } catch { return null; }
  if (u.protocol !== 'https:') return null;
  const path = u.pathname.split('/').filter(Boolean);
  if (u.hostname === 'open.spotify.com') {
    if (/^(intl-[a-z-]+|embed)$/i.test(path[0] || '')) path.shift();
    const [kind, id] = path;
    return ['track', 'album', 'playlist'].includes(kind) && /^[A-Za-z0-9]{22}$/.test(id || '') ? { service: 'spotify', kind, id, country: '' } : null;
  }
  if (u.hostname === 'music.apple.com') { // /us/album/name/123?i=456 is one song of an album; /us/song/name/456 is a song
    const [country, what] = path, last = path[path.length - 1] || '', one = u.searchParams.get('i');
    if (!/^[a-z]{2}$/i.test(country || '') || !/^\d{1,20}$/.test(last)) return null;
    if (what === 'song') return { service: 'apple', kind: 'track', id: last, country };
    if (what !== 'album') return null;
    return /^\d{1,20}$/.test(one || '') ? { service: 'apple', kind: 'track', id: one, country } : { service: 'apple', kind: 'album', id: last, country };
  }
  return null;
}

const short = (v) => String(v || '').replace(/\s+/g, ' ').trim().slice(0, 300);
const song = (s) => ({ ...s, title: short(s.title), artist: short(s.artist), album: short(s.album), preview: PREVIEW_URL.test(s.preview || '') ? s.preview : '' });

// The data inside Spotify's own embed player, for a song, album or playlist.
function spotifyTracks(html, link) {
  let e; try { e = JSON.parse(/<script id="__NEXT_DATA__" type="application\/json">([\s\S]*?)<\/script>/.exec(html)[1]).props.pageProps.state.data.entity; } catch { return { name: '', tracks: [] }; }
  if (!e) return { name: '', tracks: [] };
  const images = e.visualIdentity?.image || e.coverArt?.sources || [];
  const cover = [...images].sort((a, b) => (b.maxWidth || b.width || 0) - (a.maxWidth || a.width || 0))[0]?.url || '';
  const make = (id, title, artist, t) => song({ service: 'spotify', id, title, artist, album: link.kind === 'album' ? e.name : '', cover, preview: t.audioPreview?.url,
    duration: Math.round((t.duration || 0) / 1000), url: `https://open.spotify.com/track/${id}` });
  const tracks = link.kind === 'track'
    ? [make(link.id, e.name || e.title, (e.artists || []).map((a) => a.name).join(', '), e)]
    : (e.trackList || []).map((t) => ({ id: /^spotify:track:([A-Za-z0-9]{22})$/.exec(t.uri || '')?.[1], t })).filter((x) => x.id).map(({ id, t }) => make(id, t.title, t.subtitle, t));
  return { name: short(e.name || e.title), tracks: tracks.filter((t) => t.title).slice(0, 100) };
}
// Apple's public lookup answer.
function appleTracks(json) {
  const all = Array.isArray(json?.results) ? json.results : [];
  const tracks = all.filter((r) => r.wrapperType === 'track' && r.kind === 'song' && /^\d+$/.test(String(r.trackId))).map((r) => song({
    service: 'apple', id: String(r.trackId), title: r.trackName, artist: r.artistName, album: r.collectionName, preview: r.previewUrl,
    cover: String(r.artworkUrl100 || '').replace('100x100bb', '600x600bb'), duration: Math.round((r.trackTimeMillis || 0) / 1000),
    url: /^https:\/\/music\.apple\.com\//.test(r.trackViewUrl || '') ? r.trackViewUrl : '' }));
  return { name: short(all[0]?.collectionName), tracks: tracks.slice(0, 100) };
}
if (typeof module !== 'undefined') module.exports = { SERVICES, PREVIEW_URL, musicLink, spotifyTracks, appleTracks };
