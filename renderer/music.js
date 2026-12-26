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
  box.append(recordEl(it), el('button', { className: 'song-play', type: 'button', title: 'Play', ariaLabel: `Play ${it.title}`, onclick: (e) => { e.stopPropagation(); playSong(it); } }, '▶'));
  box.dataset.song = it.id;
  if (player.id === it.id && !songAudio.paused) box.classList.add('playing');
  return box;
}

/* ---------- playing ---------- */
const songAudio = new Audio();
songAudio.preload = 'metadata';
const player = { id: null };
const playingSong = () => db.items.find((i) => i.id === player.id && !i.trashed && i.audio);

function playSong(it, { show = true } = {}) {
  if (!it || !it.audio) return;
  if (player.id !== it.id) {
    player.id = it.id; songAudio.src = it.audio.file;
    if ('mediaSession' in navigator) navigator.mediaSession.metadata = new MediaMetadata({ title: it.title || '', artist: it.audio.artist || '', album: it.audio.album || '' });
  }
  songAudio.play().catch(() => toast('This song could not be played'));
  if (show) openTurntable(); else paintPlayer();
}
function toggleSong() {
  if (!playingSong()) return stopSong();
  if (songAudio.paused) songAudio.play().catch(() => toast('This song could not be played')); else songAudio.pause();
}
function stepSong(by) {
  const songs = musicSongs(); if (!songs.length) return stopSong();
  const i = songs.findIndex((s) => s.id === player.id);
  playSong(songs[(i + by + songs.length) % songs.length], { show: !$('#turntable').hidden });
}
function stopSong() {
  songAudio.pause(); songAudio.removeAttribute('src'); songAudio.load(); player.id = null;
  $('#turntable').hidden = true; $('#turntable').replaceChildren(); $('#nowplaying').hidden = true;
  markPlaying();
}

function turntableOpen() { return !$('#turntable').hidden; }
function openTurntable() {
  const it = playingSong(); if (!it) return;
  if (!$('#overlay').hidden) closeModal();
  const t = $('#turntable'); t.hidden = false; $('#nowplaying').hidden = true;
  const seek = el('input', { type: 'range', className: 'tt-seek', min: 0, max: 1000, value: 0, ariaLabel: 'Position in the song', oninput() { if (songAudio.duration) songAudio.currentTime = (this.value / 1000) * songAudio.duration; } });
  const btn = (cls, label, text, fn) => el('button', { type: 'button', className: cls, title: label, ariaLabel: label, onclick: fn }, text);
  t.replaceChildren(
    el('div', { className: 'tt-wall', style: it.image ? `background-image:url("${it.image}")` : '' }),
    btn('tt-close', 'Keep playing and go back (Esc)', '×', closeTurntable),
    el('div', { className: 'tt-deck' }, recordEl(it), el('div', { className: 'tt-arm' }, el('i'))),
    el('div', { className: 'tt-info' }, el('h2', {}, it.title || 'Untitled'), el('p', {}, it.text || '')),
    el('div', { className: 'tt-bar' }, el('span', { className: 'tt-now' }, '0:00'), seek, el('span', { className: 'tt-len' }, songTime(it.audio.duration))),
    el('div', { className: 'tt-keys' },
      btn('tt-key', 'Previous song', '⏮', () => stepSong(-1)),
      btn('tt-key main', 'Play or pause (Space)', '', toggleSong),
      btn('tt-key', 'Next song', '⏭', () => stepSong(1))));
  paintPlayer(); t.querySelector('.tt-key.main').focus();
}
function closeTurntable() { $('#turntable').hidden = true; $('#turntable').replaceChildren(); paintPlayer(); }

function paintBar() {
  const bar = $('#nowplaying'), it = playingSong();
  if (!it || turntableOpen()) { bar.hidden = true; return; }
  bar.hidden = false;
  const btn = (label, text, fn) => el('button', { type: 'button', title: label, ariaLabel: label, onclick: (e) => { e.stopPropagation(); fn(); } }, text);
  bar.classList.toggle('playing', !songAudio.paused);
  bar.replaceChildren(recordEl(it), el('button', { type: 'button', className: 'np-name', title: 'Open the turntable', onclick: openTurntable }, el('b', {}, it.title || 'Untitled'), el('span', {}, it.audio.artist || '')),
    btn('Play or pause', songAudio.paused ? '▶' : '❚❚', toggleSong), btn('Next song', '⏭', () => stepSong(1)), btn('Stop', '×', stopSong));
}
const markPlaying = () => document.querySelectorAll('.song-cover').forEach((c) => c.classList.toggle('playing', c.dataset.song === player.id && !songAudio.paused));
function paintPlayer() {
  const t = $('#turntable'), on = !songAudio.paused;
  t.classList.toggle('playing', on);
  const main = t.querySelector('.tt-key.main'); if (main) main.textContent = on ? '❚❚' : '▶';
  paintBar(); markPlaying();
}

songAudio.addEventListener('play', paintPlayer);
songAudio.addEventListener('pause', paintPlayer);
songAudio.addEventListener('error', () => { if (player.id) { songAudio.pause(); toast('This song could not be played'); paintPlayer(); } });
songAudio.addEventListener('ended', () => { if (musicSongs().length > 1) stepSong(1); else paintPlayer(); });
songAudio.addEventListener('loadedmetadata', () => {
  const it = playingSong(); if (!it || !Number.isFinite(songAudio.duration)) return;
  const len = $('#turntable .tt-len'); if (len) len.textContent = songTime(songAudio.duration);
  if (!it.audio.duration) { it.audio = { ...it.audio, duration: Math.round(songAudio.duration) }; persist(); }
});
songAudio.addEventListener('timeupdate', () => {
  if (player.id && !playingSong()) return stopSong(); // the song was deleted while it played
  const now = $('#turntable .tt-now'), seek = $('#turntable .tt-seek');
  if (now) now.textContent = songTime(songAudio.currentTime);
  if (seek && songAudio.duration && document.activeElement !== seek) seek.value = Math.round((songAudio.currentTime / songAudio.duration) * 1000);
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
  if (e.key === 'Escape') { e.preventDefault(); closeTurntable(); }
  else if (e.key === ' ' && e.target.tagName !== 'BUTTON') { e.preventDefault(); toggleSong(); }
}, true);
