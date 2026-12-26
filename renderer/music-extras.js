/* What sits around the player: up next, a note on a song, moods, an old favourite to hear again, a sleep timer, a ring of
   sound around the record, and adding a whole YouTube playlist. Uses the globals of app.js and music.js. */
'use strict';

const MOODS = ['chill', 'study', 'gym', 'party', 'happy', 'sad', 'love', 'drive', 'sleep'];
const DAY = 864e5;
const saveSong = (it) => { dirty.add(it.id); persist(); };
const songById = (id) => db.items.find((i) => i.id === id && !i.trashed && i.audio);

/* ---------- a note on a song, and its moods ---------- */
function noteEl(it) {
  return el('textarea', { className: 'song-note', rows: 2, value: it.memo || '', placeholder: 'Why did you save this song? Where did you hear it?', ariaLabel: 'Your note about this song',
    oninput() { it.memo = this.value.slice(0, 4000); if (!it.memo.trim()) delete it.memo; saveSong(it); } }); // the same note as on the detail view
}
function moodEl(it) {
  const box = el('div', { className: 'moods' });
  const paint = () => box.replaceChildren(...MOODS.map((m) => {
    const on = (it.moods || []).includes(m);
    return el('button', { type: 'button', className: `mood${on ? ' on' : ''}`, ariaPressed: String(on), onclick: () => { it.moods = on ? it.moods.filter((x) => x !== m) : [...(it.moods || []), m]; saveSong(it); paint(); } }, m);
  }));
  paint(); return box;
}

/* ---------- up next ---------- */
function playNext(it) { // puts a song straight after the one playing
  if (!playingSong()) return playSong(it, { show: false });
  if (it.id === player.id) return toast('That song is playing now');
  player.order = player.order.filter((x) => x !== it.id); player.base = player.base.includes(it.id) ? player.base : [...player.base, it.id];
  player.order.splice(player.order.indexOf(player.id) + 1, 0, it.id);
  paintPlayer(); toast('It plays next');
}
const comingUp = () => player.order.slice(player.order.indexOf(player.id) + 1).map(songById).filter(Boolean);
function upNextEl() {
  const songs = comingUp();
  return el('div', { className: 'tt-queue' }, el('h3', {}, 'Up next'), ...(songs.length
    ? songs.slice(0, 50).map((s) => el('button', { type: 'button', onclick: () => playSong(s, { queued: true }) }, el('b', {}, s.title || 'Untitled'), el('span', {}, s.audio.artist || '')))
    : [el('p', {}, repeat === 'all' ? 'Then the list starts again.' : 'Nothing after this song.')]));
}

/* ---------- sleep timer ---------- */
const sleeper = { minutes: 0, until: 0, timer: null };
function cycleSleep() {
  const steps = [0, 15, 30, 60];
  sleeper.minutes = steps[(steps.indexOf(sleeper.minutes) + 1) % steps.length];
  clearTimeout(sleeper.timer); sleeper.until = sleeper.minutes ? Date.now() + sleeper.minutes * 60000 : 0;
  if (sleeper.minutes) sleeper.timer = setTimeout(() => { sleeper.minutes = 0; sleeper.until = 0; deck.pause(); paintSleep(); toast('Sleep timer: music paused'); }, sleeper.minutes * 60000);
  paintSleep(); toast(sleeper.minutes ? `Music stops in ${sleeper.minutes} minutes` : 'Sleep timer is off');
}
function paintSleep() {
  const b = $('#turntable .tt-sleep'); if (!b) return;
  b.textContent = sleeper.minutes ? `Sleep ${Math.max(1, Math.ceil((sleeper.until - Date.now()) / 60000))}m` : 'Sleep timer';
  b.classList.toggle('on', !!sleeper.minutes);
}
setInterval(paintSleep, 20000);

/* ---------- a ring of sound around the record (song files only: YouTube's player gives no access to its sound) ---------- */
let analyser = null, waveFrame = 0;
function listen() { // once: the song is routed through an analyser on its way to the speakers
  if (analyser) return analyser;
  try {
    const ctx = new AudioContext(), source = ctx.createMediaElementSource(songAudio);
    analyser = ctx.createAnalyser(); analyser.fftSize = 256; analyser.smoothingTimeConstant = 0.8;
    source.connect(analyser); analyser.connect(ctx.destination);
    songAudio.addEventListener('play', () => ctx.resume());
    ctx.resume();
  } catch { analyser = null; }
  return analyser;
}
function drawWave() {
  cancelAnimationFrame(waveFrame);
  const canvas = $('#turntable .tt-wave');
  if (!canvas || deck !== songAudio || matchMedia('(prefers-reduced-motion: reduce)').matches || !listen()) return;
  const g = canvas.getContext('2d'), data = new Uint8Array(analyser.frequencyBinCount), n = 90;
  const accent = getComputedStyle(document.documentElement).getPropertyValue('--accent').trim() || '#e04855';
  const frame = () => {
    if (!canvas.isConnected) return;
    const size = canvas.clientWidth; if (canvas.width !== size) canvas.width = canvas.height = size;
    analyser.getByteFrequencyData(data);
    g.clearRect(0, 0, size, size); g.strokeStyle = accent; g.lineCap = 'round'; g.lineWidth = Math.max(2, size / 220);
    const c = size / 2, inner = size * 0.418, reach = size * 0.075;
    for (let i = 0; i < n; i++) {
      const v = data[Math.floor((i < n / 2 ? i : n - 1 - i) * 1.6)] / 255, a = (i / n) * Math.PI * 2 - Math.PI / 2;
      g.globalAlpha = 0.25 + v * 0.75; g.beginPath();
      g.moveTo(c + Math.cos(a) * inner, c + Math.sin(a) * inner);
      g.lineTo(c + Math.cos(a) * (inner + 1 + v * reach), c + Math.sin(a) * (inner + 1 + v * reach));
      g.stroke();
    }
    waveFrame = requestAnimationFrame(frame);
  };
  frame();
}

// the extra controls on the turntable
function turntableExtras(t, it) {
  if (!it.audio.yt) t.querySelector('.tt-deck').prepend(el('canvas', { className: 'tt-wave' }));
  let queue = null;
  const chip = (cls, label, fn) => el('button', { type: 'button', className: `tt-chip ${cls}`, onclick: fn }, label);
  const panel = el('div', { className: 'tt-panel', hidden: true });
  const open = (kind, build) => () => { const same = queue === kind && !panel.hidden; queue = kind; panel.hidden = same; if (!same) panel.replaceChildren(build()); };
  t.append(el('div', { className: 'tt-more' },
    chip('', 'Up next', open('queue', upNextEl)),
    chip('', 'Note', open('note', () => el('div', {}, el('h3', {}, 'Your note'), noteEl(it), el('h3', {}, 'Moods'), moodEl(it)))),
    chip('tt-sleep', 'Sleep timer', cycleSleep)), panel);
  paintSleep(); drawWave();
}

/* ---------- moods and old songs, above the Music section ---------- */
function musicBar(f, songs) {
  const used = MOODS.filter((m) => live().some((i) => i.kind === 'music' && (i.moods || []).includes(m)));
  used.forEach((m) => f.append(el('span', { className: `chip${state.mood === m ? ' on' : ''}`, onclick: () => { state.mood = state.mood === m ? null : m; render(); } }, m)));
  const old = oldSong(songs);
  if (old) f.append(el('button', { className: 'pill ghost rediscover', onclick: () => playSong(old, { show: false }) }, `↺ Hear again: ${clip(old.title || 'Untitled', 40)} (saved ${Math.floor((Date.now() - old.created) / DAY)} days ago)`));
}
// A song saved a while ago and not played lately: the same one all day, another tomorrow.
function oldSong(songs, now = Date.now()) {
  const waiting = songs.filter((s) => now - s.created > 14 * DAY && now - (s.audio.played || 0) > 14 * DAY);
  return waiting.length ? waiting[Math.floor(now / DAY) % waiting.length] : null;
}

/* ---------- playlists and albums become collections ---------- */
const playlistTag = (name, id) => `playlist-${name.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-|-$/g, '') || String(id).slice(-6).toLowerCase()}`;
function addCollection(name, tag) {
  if (!db.spaces.some((s) => s.rule === `tag:${tag}`)) db.spaces.push({ id: uid(), name, rule: `tag:${tag}`, color: SPACE_COLORS[db.spaces.length % SPACE_COLORS.length] });
}
function asCollection(name, id, items) {
  const title = String(name).slice(0, 60), tag = playlistTag(title, id);
  items.forEach((it) => { it.tags = [...new Set([...(it.tags || []), tag])]; dirty.add(it.id); });
  addCollection(title, tag);
}

/* ---------- a whole YouTube playlist ---------- */
async function addYouTubePlaylist(listId) {
  toast('Reading the playlist…');
  const list = await window.mind.youtubePlaylist(listId);
  if (!list.ids.length) return toast('No videos were found. The playlist may be private.');
  const name = (list.title || 'YouTube playlist').slice(0, 60);
  const tag = playlistTag(name, listId);
  let added = 0;
  for (const [n, id] of list.ids.entries()) {
    let it = db.items.find((i) => i.url && youtubeId(i.url) === id);
    const fresh = !it;
    if (fresh) it = { id: uid(), type: 'link', url: `https://www.youtube.com/watch?v=${id}`, created: Date.now() - n, pinned: false, title: '', text: '', tags: ['link'], color: null };
    else if (it.trashed) restoreItem(it);
    if (!it.audio) await makeYouTubeSong(it, await window.mind.youtubeInfo(id, true));
    it.title ||= `Song ${n + 1}`; it.tags = [...new Set([...(it.tags || []), tag])];
    if (fresh) { db.items.unshift(it); added++; }
    saveSong(it);
    if (n % 5 === 4) { toast(`Adding songs… ${n + 1} of ${list.ids.length}`); render(); }
  }
  addCollection(name, tag);
  persist(); render(); toast(`${added} songs added. The playlist is in Collections.`);
}
