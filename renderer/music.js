/* Music: songs you add are kept in your library and played on a turntable. The record spins while the song plays, the
   song's cover sits in the middle, and the same picture, softened, fills the background. Uses the globals of app.js. */
'use strict';

const musicSongs = () => live().filter((it) => it.kind === 'music' && it.audio);
const songTime = (s) => (Number.isFinite(s) && s >= 0 ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}` : '0:00');

/* ---------- adding songs ---------- */
function addSongItem(r, opts = {}) {
  const dupe = db.items.find((i) => i.audio && i.audio.file === r.url);
  if (dupe) { if (dupe.trashed) restoreItem(dupe); if (!opts.quiet) { render(); toast('That song is already saved'); } return dupe; }
  const bare = String(r.name || 'song').replace(/\.[^.]+$/, '').replace(/_+/g, ' ').trim();
  const split = /^(.+?)\s+-\s+(.+)$/.exec(bare); // "Artist - Title" when the file says nothing about itself
  const title = r.title || (split ? split[2] : bare), artist = r.artist || (!r.title && split ? split[1] : '');
  const it = withSection({ id: uid(), type: 'link', kind: 'music', title, text: [artist, r.album].filter(Boolean).join(' · '), url: '', tags: ['link', 'music'],
    created: r.created || Date.now(), pinned: false, color: null, audio: { file: r.url, name: r.name || '', size: r.size || 0, ext: r.ext || '', artist, album: r.album || '', duration: 0 },
    ...(r.cover ? { image: r.cover } : {}) });
  db.items.unshift(it);
  if (!opts.quiet) { persist(); render(); toast('Song saved'); detectQueue(); }
  return it;
}
async function addSongPath(p, opts = {}) {
  if (!p) return null;
  const r = await window.mind.audioAdd(p);
  if (!r.ok) { if (!opts.quiet) toast(r.error); return null; }
  return addSongItem(r, opts);
}
async function addSongFiles() { for (const p of await window.mind.audioPick()) await addSongPath(p); }

/* ---------- songs from YouTube ---------- */
async function makeYouTubeSong(it, known) { // turns a saved YouTube link into a song
  const id = youtubeId(it.url); if (!id) return false;
  const info = known || await window.mind.youtubeInfo(id);
  const artist = String(info.author || '').replace(/ - Topic$/, '');
  it.kind = 'music'; it.musicChecked = true; it.audio = { yt: id, artist, duration: it.audio?.duration || Number(it.video?.duration) || 0 };
  if (info.title && (!it.title || it.title === it.url || / - YouTube$/.test(it.title))) it.title = info.title;
  if (!it.text) it.text = artist;
  if (info.image) { it.image = info.image; it.color = await dominantColor(info.image); }
  it.tags = [...new Set([...(it.tags || []).filter((t) => t !== 'video' && t !== 'product'), 'link', 'music'])];
  it.site = 'YouTube'; delete it.fetching; delete it.fetchFailed; autoSection(it);
  return true;
}
/* ---------- songs from Spotify and Apple Music ---------- */
function makeServiceSong(it, t) {
  it.kind = 'music'; it.musicChecked = true; it.audio = { service: t.service, id: t.id, artist: t.artist, album: t.album, preview: t.preview, duration: t.duration };
  it.title = t.title; it.text = [t.artist, t.album].filter(Boolean).join(' · ');
  if (t.cover) it.image = t.cover;
  it.tags = [...new Set([...(it.tags || []).filter((x) => x !== 'product'), 'link', 'music', t.service])];
  it.site = SERVICES[t.service]; delete it.summary; delete it.article; delete it.fetching; delete it.fetchFailed; autoSection(it);
}
async function addServiceMusic(url) {
  const link = musicLink(url); if (!link) return;
  toast(`Reading from ${SERVICES[link.service]}…`);
  const found = await window.mind.musicLink(url);
  if (!found.tracks.length) return toast('No songs were found. The link may be private.');
  const items = [];
  for (const [n, t] of found.tracks.entries()) {
    let it = db.items.find((i) => (i.audio?.service === t.service && i.audio.id === t.id) || i.url === t.url || (link.kind === 'track' && i.url === url));
    const fresh = !it;
    if (fresh) it = { id: uid(), type: 'link', url: t.url || url, created: Date.now() - n, pinned: false, title: '', text: '', tags: ['link'], color: null };
    else if (it.trashed) restoreItem(it);
    makeServiceSong(it, t);
    if (it.image) it.color = await dominantColor(it.image);
    if (fresh) db.items.unshift(it);
    dirty.add(it.id); items.push(it);
  }
  if (link.kind !== 'track') asCollection(found.name || `${SERVICES[link.service]} ${link.kind}`, link.id, items);
  persist(); render(); toast(link.kind === 'track' ? 'Song saved' : `${items.length} songs saved. They are in Collections.`);
}

// Puts a saved YouTube link in Music when it is a song: by its address or title, else by YouTube's own category.
async function sortIfSong(it) {
  const link = !it.audio && !it.musicChecked && musicLink(it.url);
  if (link && link.kind === 'track') {
    const found = await window.mind.musicLink(it.url); if (!found.tracks[0]) return false;
    makeServiceSong(it, found.tracks[0]); if (it.image) it.color = await dominantColor(it.image);
    return true;
  }
  const id = youtubeId(it.url); if (!id || it.audio || it.musicChecked) return false;
  const info = await window.mind.youtubeInfo(id);
  if (info.music || looksLikeSong(it.url, it.title, info.author)) return makeYouTubeSong(it, info);
  if (info.checked) it.musicChecked = true; // YouTube answered and it is not music: not asked again
  return false;
}
// Once, for links saved before Capsa knew about songs. One at a time, and only those filed as videos.
async function sortSavedSongs() {
  for (const it of live().filter((i) => !i.fetching && !i.musicChecked && !i.audio && ((i.kind === 'video' && youtubeId(i.url)) || musicLink(i.url)?.kind === 'track'))) {
    const moved = await sortIfSong(it);
    if (moved || it.musicChecked) { dirty.add(it.id); persist(); }
    if (moved && $('#overlay').hidden) render();
    await new Promise((r) => setTimeout(r, 800));
  }
}

async function addYouTubeSong() {
  const v = await ask('Add music from a link', [{ key: 'url', label: 'YouTube, Spotify or Apple Music link', hint: 'A playlist or album link adds every song. Spotify and Apple Music play 30-second previews.' }], 'Add');
  if (!v) return;
  if (musicLink(v.url)) return addServiceMusic(v.url);
  if (youtubeListId(v.url)) return addYouTubePlaylist(youtubeListId(v.url));
  if (!youtubeId(v.url)) return toast('That is not a YouTube, Spotify or Apple Music link');
  const id = youtubeId(v.url);
  const old = db.items.find((i) => i.url && youtubeId(i.url) === id);
  if (old && old.trashed) restoreItem(old);
  const it = old || { id: uid(), type: 'link', url: v.url, created: Date.now(), pinned: false, title: v.url, text: '', tags: ['link'], color: null };
  toast('Adding the song…');
  await makeYouTubeSong(it);
  if (!old) db.items.unshift(it);
  dirty.add(it.id); persist(); render(); toast(old ? 'Moved to Music' : 'Song saved');
}
async function playAsMusic(it) { await makeYouTubeSong(it); dirty.add(it.id); persist(); render(); playSong(it); }
function keepAsVideo(it) {
  if (player.id === it.id) stopSong();
  it.kind = 'video'; it.musicChecked = true; delete it.audio; it.tags = [...new Set([...(it.tags || []).filter((t) => t !== 'music'), 'video'])];
  autoSection(it); dirty.add(it.id); persist(); closeModal();
}
// the buttons for the detail view
function musicButtons(it) {
  const b = (label, cls, fn) => el('button', { className: `pill${cls ? ' ' + cls : ''}`, onclick: fn }, label);
  if (it.audio) return [b('▶ Play', '', () => playSong(it)), b('Play next', 'ghost', () => playNext(it)), ...(it.audio.yt ? [b('Keep as video', 'ghost', () => keepAsVideo(it))] : [])];
  const link = musicLink(it.url);
  if (link) return [b(link.kind === 'track' ? '♫ Play as music' : '♫ Add its songs to Music', 'ghost', async () => { closeModal(); await addServiceMusic(it.url); })];
  return it.url && youtubeId(it.url) ? [b('♫ Play as music', 'ghost', () => playAsMusic(it))] : [];
}

/* ---------- the record ---------- */
function recordEl(it) {
  const label = el('div', { className: 'vinyl-label' });
  if (it.image) label.append(el('img', { src: it.image, alt: '', draggable: false }));
  else label.append(el('span', {}, (String(it.title || '').trim()[0] || '♪').toUpperCase()));
  return el('div', { className: 'vinyl' }, label, el('i', { className: 'vinyl-hole' }));
}
function songCoverEl(it, big) {
  const box = el('div', { className: `song-cover${big ? ' big' : ''}` });
  if (it.image) box.append(el('div', { className: 'song-wall', style: `background-image:url("${it.image}")` }));
  const button = el('button', { className: 'song-play', type: 'button', onclick: (e) => { e.stopPropagation(); if (player.id === it.id) toggleSong(); else playSong(it, { show: false }); } });
  button.dataset.title = it.title || '';
  box.append(recordEl(it), button);
  box.dataset.song = it.id;
  paintCover(box);
  return box;
}

/* ---------- playing ---------- */
const songAudio = new Audio();
songAudio.preload = 'metadata';
songAudio.crossOrigin = 'anonymous'; // lets the sound be drawn (music-extras.js); without it the analyser would mute the song
const ytDeck = new YouTubeDeck();
let deck = songAudio; // what is playing now: a song file, or YouTube's player
addEventListener('message', (e) => ytDeck.receive(e));
const player = { id: null, base: [], order: [], from: '' }; // base: the songs being played, as shown; order: as they will play
const playingSong = () => db.items.find((i) => i.id === player.id && !i.trashed && i.audio);

const kept = (key, fallback) => { try { return localStorage.getItem(key) ?? fallback; } catch { return fallback; } };
const keep = (key, value) => { try { localStorage.setItem(key, value); } catch { /* storage unavailable */ } };
let shuffle = kept('shuffle', 'off') === 'on';
let repeat = REPEATS.includes(kept('repeat', 'off')) ? kept('repeat', 'off') : 'off';
let volume = Math.min(1, Math.max(0, Number(kept('volume', 1)) || 0));
function setVolume(v) {
  volume = v; songAudio.volume = v; ytDeck.volume = v; keep('volume', v);
  document.querySelectorAll('input.volume').forEach((i) => { if (i !== document.activeElement) i.value = Math.round(v * 100); });
}
setVolume(volume);
const volumeEl = () => el('label', { className: 'vol', title: 'Volume' }, el('span', {}, '🔊'),
  el('input', { type: 'range', className: 'volume', min: 0, max: 100, value: Math.round(volume * 100), ariaLabel: 'Volume', oninput() { setVolume(this.value / 100); } }));

const playable = (i) => !!(i.audio && (i.audio.file || i.audio.yt || i.audio.preview));
// What plays after what: the songs on screen when play was pressed (a collection, a tag, a search), else every song.
function startQueue(it) {
  const shown = visible().filter((i) => i.kind === 'music' && playable(i)).map((i) => i.id);
  const inView = shown.includes(it.id);
  player.base = inView ? shown : musicSongs().filter(playable).map((i) => i.id);
  player.from = inView && state.space ? db.spaces.find((s) => s.id === state.space)?.name || '' : '';
  player.order = shuffle ? shuffled(player.base, it.id) : [...player.base];
}
function playAll(songs) {
  if (!songs.length) return;
  const first = songs[shuffle ? Math.floor(Math.random() * songs.length) : 0];
  if (player.id === first.id) silence(), (player.id = null);
  playSong(first, { show: false });
}
function toggleShuffle() {
  shuffle = !shuffle; keep('shuffle', shuffle ? 'on' : 'off');
  player.order = shuffle ? shuffled(player.base, player.id) : [...player.base];
  paintPlayer(); toast(shuffle ? 'Shuffle is on' : 'Shuffle is off');
}
function cycleRepeat() {
  repeat = REPEATS[(REPEATS.indexOf(repeat) + 1) % REPEATS.length]; keep('repeat', repeat);
  paintPlayer(); toast({ off: 'Repeat is off', all: 'Repeating all songs', one: 'Repeating this song' }[repeat]);
}

function playSong(it, { show = true, queued = false } = {}) {
  if (!it || !it.audio) return;
  if (!playable(it)) return toast(`${SERVICES[it.audio.service] || 'This service'} shares no preview of this song. Open it to listen.`);
  if (!queued) startQueue(it);
  it.audio = { ...it.audio, played: Date.now() }; dirty.add(it.id); persist();
  if (player.id !== it.id) {
    silence();
    player.id = it.id;
    if (it.audio.yt) { deck = ytDeck; $('#ytbox').hidden = false; ytDeck.load(it.audio.yt, $('#ytbox')); }
    else { deck = songAudio; songAudio.src = it.audio.file || it.audio.preview; }
    if ('mediaSession' in navigator) navigator.mediaSession.metadata = new MediaMetadata({ title: it.title || '', artist: it.audio.artist || '', album: it.audio.album || '' });
  }
  deck.play().catch(() => toast('This song could not be played'));
  if (show) openTurntable(); else paintPlayer();
}
function toggleSong() {
  if (!playingSong()) return stopSong();
  if (deck.paused) deck.play().catch(() => toast('This song could not be played')); else deck.pause();
}
function stepSong(by, ended = false) {
  const here = new Set(musicSongs().map((s) => s.id)); // songs deleted since are passed over
  const id = nextSong(player.order.filter((x) => here.has(x) || x === player.id), player.id, by, repeat, ended);
  if (!id) return paintPlayer(); // the end of the list
  if (id === player.id) { deck.currentTime = 0; deck.play().catch(() => {}); return; }
  playSong(db.items.find((i) => i.id === id), { show: !$('#turntable').hidden, queued: true });
}
function stopSong() {
  silence(); player.id = null;
  $('#turntable').hidden = true; $('#turntable').replaceChildren(); $('#nowplaying').hidden = true;
  markPlaying();
}

function silence() { // whichever deck was in use is emptied
  songAudio.pause(); songAudio.removeAttribute('src'); songAudio.load();
  ytDeck.unload($('#ytbox')); $('#ytbox').hidden = true;
}

function turntableOpen() { return !$('#turntable').hidden; }
function openTurntable() {
  const it = playingSong(); if (!it) return;
  if (!$('#overlay').hidden) closeModal();
  const t = $('#turntable'); t.hidden = false; watchVideo(false); $('#nowplaying').hidden = true;
  const seek = el('input', { type: 'range', className: 'tt-seek', min: 0, max: 1000, value: 0, ariaLabel: 'Position in the song', oninput() { if (deck.duration) deck.currentTime = (this.value / 1000) * deck.duration; } });
  const btn = (cls, label, text, fn) => el('button', { type: 'button', className: cls, title: label, ariaLabel: label, onclick: fn }, text);
  t.replaceChildren(
    el('div', { className: 'tt-wall', style: it.image ? `background-image:url("${it.image}")` : '' }),
    btn('tt-close', 'Keep playing and go back (Esc)', '×', closeTurntable),
    it.audio.yt ? btn('tt-watch', 'Show the video instead of the record', 'Watch video', () => watchVideo(!t.classList.contains('watch'))) : '',
    el('div', { className: 'tt-deck' }, recordEl(it), el('div', { className: 'tt-arm' }, el('i'))),
    el('div', { className: 'tt-info' }, el('h2', {}, it.title || 'Untitled'), el('p', {}, (it.audio.yt ? it.audio.artist : it.text) || ''), el('p', { className: 'tt-from' }, [it.audio.service ? `30-second preview from ${SERVICES[it.audio.service]}` : '', player.from, player.order.length > 1 ? `${player.order.indexOf(it.id) + 1} of ${player.order.length}` : ''].filter(Boolean).join(' · '))),
    el('div', { className: 'tt-bar' }, el('span', { className: 'tt-now' }, '0:00'), seek, el('span', { className: 'tt-len' }, songTime(it.audio.duration))),
    it.audio.service ? el('button', { type: 'button', className: 'tt-chip tt-full', onclick: () => { deck.pause(); window.mind.openExternal(it.url); } }, `Full song in ${SERVICES[it.audio.service]} ↗`) : '',
    el('div', { className: 'tt-keys' },
      btn('tt-key shuffle', 'Shuffle', '⇄', toggleShuffle),
      btn('tt-key', 'Previous song', '⏮', () => stepSong(-1)),
      btn('tt-key main', 'Play or pause (Space)', '', toggleSong),
      btn('tt-key', 'Next song', '⏭', () => stepSong(1)),
      btn('tt-key repeat', 'Repeat', '↻', cycleRepeat)),
    volumeEl());
  turntableExtras(t, it); paintPlayer(); t.querySelector('.tt-key.main').focus();
}
function watchVideo(on) { // the video is out of sight unless asked for; this is also how an advert's "Skip" button is reached
  $('#turntable').classList.toggle('watch', on); $('#ytbox').classList.toggle('watch', on);
  const b = $('#turntable .tt-watch'); if (b) b.textContent = on ? 'Show record' : 'Watch video';
}
function closeTurntable() { $('#turntable').hidden = true; $('#turntable').replaceChildren(); paintPlayer(); }

function paintBar() {
  const bar = $('#nowplaying'), it = playingSong();
  if (!it || turntableOpen()) { bar.hidden = true; return; }
  bar.hidden = false;
  const btn = (label, text, fn) => el('button', { type: 'button', title: label, ariaLabel: label, onclick: (e) => { e.stopPropagation(); fn(); } }, text);
  bar.classList.toggle('playing', !deck.paused);
  bar.replaceChildren(recordEl(it), el('button', { type: 'button', className: 'np-name', title: 'Open the turntable', onclick: openTurntable }, el('b', {}, it.title || 'Untitled'), el('span', {}, it.audio.artist || '')),
    btn('Play or pause', deck.paused ? '▶' : '❚❚', toggleSong), btn('Next song', '⏭', () => stepSong(1)), volumeEl(), btn('Stop', '×', stopSong));
}
// a card's own record spins, and its button turns into pause, while its song is the one playing
function paintCover(c) {
  const on = c.dataset.song === player.id && !deck.paused, b = c.querySelector('.song-play');
  c.classList.toggle('playing', on);
  b.textContent = on ? '❚❚' : '▶'; b.title = on ? 'Pause' : 'Play'; b.ariaLabel = `${b.title} ${b.dataset.title}`;
}
const markPlaying = () => document.querySelectorAll('.song-cover').forEach(paintCover);
function paintPlayer() {
  const t = $('#turntable'), on = !deck.paused;
  if (!turntableOpen()) $('#ytbox').classList.remove('watch');
  t.classList.toggle('playing', on);
  const main = t.querySelector('.tt-key.main'); if (main) main.textContent = on ? '❚❚' : '▶';
  const sh = t.querySelector('.tt-key.shuffle'); if (sh) { sh.classList.toggle('on', shuffle); sh.ariaPressed = String(shuffle); }
  const rp = t.querySelector('.tt-key.repeat'); if (rp) { rp.classList.toggle('on', repeat !== 'off'); rp.textContent = repeat === 'one' ? '↻1' : '↻'; rp.title = `Repeat: ${repeat}`; }
  paintBar(); markPlaying();
}

// both decks report the same things; only the one in use is listened to
const on = (name, fn) => [songAudio, ytDeck].forEach((d) => d.addEventListener(name, () => { if (d === deck) fn(); }));
on('play', paintPlayer);
on('pause', paintPlayer);
on('error', () => { if (player.id) { deck.pause(); toast(deck === ytDeck ? 'YouTube will not play this video here. Press Open on its card.' : 'This song could not be played'); paintPlayer(); } });
on('ended', () => stepSong(1, true));
on('loadedmetadata', () => {
  const it = playingSong(); if (!it || !Number.isFinite(deck.duration)) return;
  const len = $('#turntable .tt-len'); if (len) len.textContent = songTime(deck.duration);
  if (!it.audio.duration) { it.audio = { ...it.audio, duration: Math.round(deck.duration) }; persist(); }
});
on('timeupdate', () => {
  if (player.id && !playingSong()) return stopSong(); // the song was deleted while it played
  const now = $('#turntable .tt-now'), seek = $('#turntable .tt-seek');
  if (now) now.textContent = songTime(deck.currentTime);
  if (seek && deck.duration && document.activeElement !== seek) seek.value = Math.round((deck.currentTime / deck.duration) * 1000);
});
if ('mediaSession' in navigator) { // the keyboard's media keys and the system's player controls
  navigator.mediaSession.setActionHandler('play', toggleSong);
  navigator.mediaSession.setActionHandler('pause', toggleSong);
  navigator.mediaSession.setActionHandler('previoustrack', () => stepSong(-1));
  navigator.mediaSession.setActionHandler('nexttrack', () => stepSong(1));
}
// While the turntable covers the window, keys belong to it, not to the cards underneath.
addEventListener('keydown', (e) => {
  if (!turntableOpen() || e.ctrlKey || e.metaKey || e.altKey) return;
  e.stopImmediatePropagation();
  if (e.target.tagName === 'TEXTAREA') { if (e.key === 'Escape') { e.preventDefault(); e.target.blur(); } return; } // typing a note
  if (e.key === 'Escape') { e.preventDefault(); if ($('#turntable').classList.contains('watch')) watchVideo(false); else closeTurntable(); }
  else if (e.key === ' ' && e.target.tagName !== 'BUTTON') { e.preventDefault(); toggleSong(); }
}, true);
