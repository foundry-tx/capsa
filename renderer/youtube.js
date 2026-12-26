/* YouTube songs: recognising a link, and a "deck" that drives YouTube's own player so the turntable can treat it like a
   song file. Nothing is downloaded from YouTube, and its player stays on screen while it plays, as YouTube requires. */
'use strict';

// The 11-character video id in a YouTube link, or '' when it is not a link to one video.
function youtubeId(url) {
  let u; try { u = new URL(String(url)); } catch { return ''; }
  if (u.protocol !== 'https:' && u.protocol !== 'http:') return '';
  const host = u.hostname.replace(/^(www|m|music)\./, ''), path = u.pathname.split('/').filter(Boolean);
  let id = '';
  if (host === 'youtu.be') id = path[0];
  else if (host === 'youtube.com' || host === 'youtube-nocookie.com') id = path[0] === 'watch' ? u.searchParams.get('v') : ['shorts', 'embed', 'live'].includes(path[0]) ? path[1] : '';
  return /^[\w-]{11}$/.test(id || '') ? id : '';
}
// The id of a playlist link (youtube.com/playlist?list=…), or ''. A video link that also names a list is just the video.
function youtubeListId(url) {
  let u; try { u = new URL(String(url)); } catch { return ''; }
  const host = u.hostname.replace(/^(www|m|music)\./, ''), id = u.searchParams.get('list') || '';
  return /^https?:$/.test(u.protocol) && host === 'youtube.com' && u.pathname === '/playlist' && /^[\w-]{10,60}$/.test(id) ? id : '';
}
// Saved links that are clearly songs go to Music by themselves; anything else can be moved there with a button.
const looksLikeSong = (url, title = '', author = '') => /^https?:\/\/music\.youtube\.com\//i.test(url) || / - Topic$/.test(author)
  || /\b(official (music )?(video|audio)|lyric video|lyrics|full song|audio song)\b/i.test(title);

const YT_ORIGIN = 'https://www.youtube-nocookie.com';
class YouTubeDeck extends EventTarget {
  constructor() { super(); this.frame = null; this.level = 1; this.clear(); }
  clear() { this.paused = true; this.duration = NaN; this.time = 0; this.heard = false; this.error = null; clearInterval(this.hello); }
  emit(name) { this.dispatchEvent(new Event(name)); }
  send(data) { this.frame?.contentWindow?.postMessage(JSON.stringify({ id: 'capsa', channel: 'widget', ...data }), YT_ORIGIN); }
  command(func, ...args) { this.send({ event: 'command', func, args }); }
  get volume() { return this.level; }
  set volume(v) { this.level = v; this.command('setVolume', Math.round(v * 100)); }
  load(id, box) {
    this.clear();
    const f = document.createElement('iframe');
    f.src = `${YT_ORIGIN}/embed/${encodeURIComponent(id)}?enablejsapi=1&autoplay=1&playsinline=1&rel=0&fs=0&controls=0&iv_load_policy=3`;
    f.allow = 'autoplay; encrypted-media'; f.title = 'YouTube player';
    f.onload = () => { // the player only reports back once it has been asked, and is not always ready at once
      let tries = 0; clearInterval(this.hello);
      this.hello = setInterval(() => { if (this.heard || ++tries > 40) return clearInterval(this.hello); this.send({ event: 'listening' }); }, 250);
    };
    this.frame = f; box.replaceChildren(f);
  }
  unload(box) { this.clear(); this.frame = null; box.replaceChildren(); }
  play() { this.command('playVideo'); return Promise.resolve(); }
  pause() { this.command('pauseVideo'); }
  get currentTime() { return this.time; }
  set currentTime(s) { this.time = s; this.command('seekTo', s, true); }
  // one message from the player
  receive(e) {
    if (!this.frame || e.source !== this.frame.contentWindow || e.origin !== YT_ORIGIN) return;
    let m; try { m = JSON.parse(e.data); } catch { return; }
    if (!this.heard) { this.heard = true; this.command('addEventListener', 'onStateChange'); this.command('addEventListener', 'onError'); this.volume = this.level; }
    if (m.event === 'onError') { this.error = m.info; return this.emit('error'); }
    const info = m.event === 'onStateChange' ? { playerState: m.info } : m.info;
    if (!info || typeof info !== 'object') return;
    if (Number.isFinite(info.duration) && info.duration > 0 && info.duration !== this.duration) { this.duration = info.duration; this.emit('loadedmetadata'); }
    if (Number.isFinite(info.currentTime)) { this.time = info.currentTime; this.emit('timeupdate'); }
    const s = info.playerState;
    if (s === 1 && this.paused) { this.paused = false; this.emit('play'); }
    else if ((s === 2 || s === 0) && !this.paused) { this.paused = true; this.emit('pause'); if (s === 0) this.emit('ended'); }
  }
}
if (typeof module !== 'undefined') module.exports = { youtubeListId, youtubeId, looksLikeSong, YouTubeDeck };
