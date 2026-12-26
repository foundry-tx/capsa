// Reads a song's own details (title, artist, album, cover picture) from the file, without opening or decoding the sound.
// Understands ID3v2 (MP3, and some AAC), FLAC, MP4 (M4A) and Ogg (Vorbis and Opus). Every read is bounded, and a damaged or
// hostile file only means "no details", never a crash.
const fs = require('fs');

const AUDIO_MIME = { mp3: 'audio/mpeg', m4a: 'audio/mp4', aac: 'audio/aac', ogg: 'audio/ogg', oga: 'audio/ogg', opus: 'audio/ogg', flac: 'audio/flac', wav: 'audio/wav' };
const AUDIO_EXT = Object.keys(AUDIO_MIME);
const MAX_TAG = 20e6; // the largest block of details (cover included) that is read
const MAX_TEXT = 300;

// Is this really the kind of sound file its name says? (the first bytes)
function looksLikeAudio(head, ext) {
  const s = head.toString('latin1', 0, 12), frame = head[0] === 0xff && (head[1] & 0xe0) === 0xe0; // MPEG and AAC frame start
  if (ext === 'mp3' || ext === 'aac') return s.startsWith('ID3') || frame;
  if (ext === 'm4a') return s.slice(4, 8) === 'ftyp';
  if (ext === 'ogg' || ext === 'oga' || ext === 'opus') return s.startsWith('OggS');
  if (ext === 'flac') return s.startsWith('fLaC') || s.startsWith('ID3');
  if (ext === 'wav') return s.startsWith('RIFF') && s.slice(8, 12) === 'WAVE';
  return false;
}

const tidy = (v) => String(v || '').replace(/\0+$/g, '').replace(/\0/g, ', ').replace(/[\x00-\x1f\x7f]/g, ' ').trim().slice(0, MAX_TEXT);
const picture = (data) => { // a cover is only accepted as a JPEG or PNG, judged by its bytes
  if (!data || data.length < 100) return null;
  if (data[0] === 0xff && data[1] === 0xd8) return { mime: 'image/jpeg', data };
  if (data.readUInt32BE(0) === 0x89504e47) return { mime: 'image/png', data };
  return null;
};
const read = (fd, at, len) => { const b = Buffer.alloc(Math.max(0, len)); const n = fs.readSync(fd, b, 0, b.length, at); return b.subarray(0, n); };

/* ---------- ID3v2 (MP3) ---------- */
const syncsafe = (b, i) => ((b[i] & 0x7f) << 21) | ((b[i + 1] & 0x7f) << 14) | ((b[i + 2] & 0x7f) << 7) | (b[i + 3] & 0x7f);
function id3Text(b) {
  if (!b.length) return '';
  const enc = b[0], body = b.subarray(1);
  if (enc === 1 || enc === 2) { // UTF-16, with a byte-order mark for 1 and big-endian for 2
    let be = enc === 2, start = 0;
    if (body[0] === 0xfe && body[1] === 0xff) { be = true; start = 2; } else if (body[0] === 0xff && body[1] === 0xfe) { be = false; start = 2; }
    const part = Buffer.from(body.subarray(start, start + ((body.length - start) & ~1)));
    if (be) part.swap16();
    return tidy(part.toString('utf16le'));
  }
  return tidy(body.toString(enc === 3 ? 'utf8' : 'latin1'));
}
function id3Picture(b, v2) {
  const enc = b[0]; let i = 1;
  if (v2) i += 3; else { const end = b.indexOf(0, i); if (end < 0) return null; i = end + 1; } // the picture's type name
  i += 1; // what the picture shows (front cover, artist…)
  if (enc === 1 || enc === 2) { while (i + 1 < b.length && (b[i] || b[i + 1])) i += 2; i += 2; } else { while (i < b.length && b[i]) i++; i += 1; } // description
  return picture(b.subarray(i));
}
function fromId3(fd) {
  const h = read(fd, 0, 10);
  if (h.toString('latin1', 0, 3) !== 'ID3') return null;
  const ver = h[3], size = syncsafe(h, 6), out = {};
  if (ver < 2 || ver > 4 || size > MAX_TAG) return out;
  let tag = read(fd, 10, size);
  if (h[5] & 0x80 && ver < 4) tag = Buffer.from(tag.toString('latin1').replace(/\xff\x00/g, '\xff'), 'latin1'); // "unsynchronised"
  let i = 0;
  if (h[5] & 0x40 && ver > 2) i = ver === 4 ? syncsafe(tag, 0) : tag.readUInt32BE(0) + 4; // an extended header comes first
  const idLen = ver === 2 ? 3 : 4, headLen = ver === 2 ? 6 : 10;
  while (i + headLen <= tag.length) {
    const id = tag.toString('latin1', i, i + idLen);
    if (!/^[A-Z0-9]+$/.test(id)) break;
    const n = ver === 2 ? tag.readUIntBE(i + 3, 3) : ver === 4 ? syncsafe(tag, i + 4) : tag.readUInt32BE(i + 4);
    if (!n || i + headLen + n > tag.length) break;
    const body = tag.subarray(i + headLen, i + headLen + n);
    if (id === 'TIT2' || id === 'TT2') out.title = id3Text(body);
    else if (id === 'TPE1' || id === 'TP1') out.artist = id3Text(body);
    else if (id === 'TALB' || id === 'TAL') out.album = id3Text(body);
    else if ((id === 'APIC' || id === 'PIC') && !out.picture) out.picture = id3Picture(body, ver === 2);
    i += headLen + n;
  }
  return out;
}

/* ---------- Vorbis comments (FLAC and Ogg) ---------- */
function vorbisComments(b) {
  const out = {};
  if (b.length < 8) return out;
  let i = 4 + b.readUInt32LE(0); // skip the maker's name
  if (i + 4 > b.length) return out;
  const count = Math.min(b.readUInt32LE(i), 500); i += 4;
  for (let k = 0; k < count && i + 4 <= b.length; k++) {
    const n = b.readUInt32LE(i); i += 4;
    if (n > b.length - i) break;
    if (n < 2000) {
      const line = b.toString('utf8', i, i + n), eq = line.indexOf('='), key = line.slice(0, eq).toLowerCase();
      if (key === 'title' || key === 'artist' || key === 'album') out[key] = tidy(line.slice(eq + 1));
    }
    i += n;
  }
  return out;
}
function flacPicture(b) {
  let i = 4;
  const skip = () => { i += 4 + b.readUInt32BE(i); };
  skip(); skip(); // type name, description
  i += 16; // width, height, depth, colours
  const n = b.readUInt32BE(i);
  return picture(b.subarray(i + 4, i + 4 + n));
}
function fromFlac(fd) {
  if (read(fd, 0, 4).toString('latin1') !== 'fLaC') return null;
  let at = 4, out = {};
  for (let k = 0; k < 64; k++) {
    const h = read(fd, at, 4); if (h.length < 4) break;
    const type = h[0] & 0x7f, n = h.readUIntBE(1, 3); at += 4;
    if (type === 4 && n < MAX_TAG) out = { ...out, ...vorbisComments(read(fd, at, n)) };
    if (type === 6 && n < MAX_TAG && !out.picture) out.picture = flacPicture(read(fd, at, n));
    at += n;
    if (h[0] & 0x80) break;
  }
  return out;
}
function fromOgg(fd) {
  const head = read(fd, 0, 256 * 1024);
  if (head.toString('latin1', 0, 4) !== 'OggS') return null;
  for (const mark of ['OpusTags', '\x03vorbis']) {
    const i = head.indexOf(Buffer.from(mark, 'latin1'));
    if (i >= 0) return vorbisComments(head.subarray(i + mark.length));
  }
  return {};
}

/* ---------- MP4 (M4A) ---------- */
function* atoms(b, from = 0, to = b.length) {
  let i = from;
  while (i + 8 <= to) {
    const n = b.readUInt32BE(i);
    if (n < 8 || i + n > to) return;
    yield { type: b.toString('latin1', i + 4, i + 8), start: i + 8, end: i + n };
    i += n;
  }
}
const child = (b, a, type) => { if (!a) return null; for (const c of atoms(b, a.start + (a.type === 'meta' ? 4 : 0), a.end)) if (c.type === type) return c; return null; };
function fromMp4(fd) {
  if (read(fd, 4, 4).toString('latin1') !== 'ftyp') return null;
  const size = fs.fstatSync(fd).size;
  let at = 0, moov = null;
  for (let k = 0; k < 200 && at + 8 <= size; k++) { // walk the top level; "moov" (the details) is often after the sound itself
    const h = read(fd, at, 16); if (h.length < 8) break;
    let n = h.readUInt32BE(0), head = 8;
    if (n === 1 && h.length >= 16) { n = Number(h.readBigUInt64BE(8)); head = 16; } else if (n === 0) n = size - at;
    if (n < head) break;
    if (h.toString('latin1', 4, 8) === 'moov') { if (n - head < MAX_TAG) moov = read(fd, at + head, n - head); break; }
    at += n;
  }
  const out = {};
  if (!moov) return out;
  const root = { type: 'moov', start: 0, end: moov.length };
  const ilst = child(moov, child(moov, child(moov, root, 'udta'), 'meta'), 'ilst');
  if (!ilst) return out;
  for (const item of atoms(moov, ilst.start, ilst.end)) {
    const d = child(moov, item, 'data'); if (!d) continue;
    const value = moov.subarray(d.start + 8, d.end);
    if (item.type === '\xa9nam') out.title = tidy(value.toString('utf8'));
    else if (item.type === '\xa9ART') out.artist = tidy(value.toString('utf8'));
    else if (item.type === '\xa9alb') out.album = tidy(value.toString('utf8'));
    else if (item.type === 'covr' && !out.picture) out.picture = picture(value);
  }
  return out;
}

function readAudioInfo(file) {
  let fd;
  try {
    fd = fs.openSync(file, 'r');
    const found = fromId3(fd) || fromFlac(fd) || fromOgg(fd) || fromMp4(fd) || {};
    return { title: found.title || '', artist: found.artist || '', album: found.album || '', picture: found.picture || null };
  } catch { return { title: '', artist: '', album: '', picture: null }; }
  finally { if (fd !== undefined) fs.closeSync(fd); }
}

// Which bytes a "Range: bytes=…" header asks for: null for the whole file, false when it cannot be satisfied.
function byteRange(header, size) {
  const m = /^bytes=(\d*)-(\d*)$/.exec(String(header || '').trim());
  if (!m || (!m[1] && !m[2])) return null;
  const start = m[1] ? Number(m[1]) : Math.max(0, size - Number(m[2])); // "-500" means the last 500
  const end = m[1] && m[2] ? Math.min(Number(m[2]), size - 1) : size - 1;
  return start > end || start >= size ? false : { start, end };
}
// The player jumps around in a song by asking for part of the file, so the answer must be exactly that part.
function serveRange(file, header, headers, Readable) {
  const size = fs.statSync(file).size, r = byteRange(header, size);
  if (r === false) return new Response(null, { status: 416, headers: { ...headers, 'content-range': `bytes */${size}` } });
  const { start, end } = r || { start: 0, end: size - 1 };
  const out = { ...headers, 'accept-ranges': 'bytes', 'content-length': String(Math.max(0, end - start + 1)), ...(r ? { 'content-range': `bytes ${start}-${end}/${size}` } : {}) };
  return new Response(size ? Readable.toWeb(fs.createReadStream(file, { start, end })) : null, { status: r ? 206 : 200, headers: out });
}

// The category written on a YouTube video's page ("Music", "Education"…), or '' when the page does not say.
const youtubeCategory = (html) => (/itemprop="genre" content="([^"]{1,60})"/.exec(html) || /"category":"([^"\\]{1,60})"/.exec(html) || [])[1] || '';

// The video ids listed on a YouTube playlist page, in order, and its name. Only the first page (about 100) is there.
function youtubePlaylist(html) {
  const ids = [...html.matchAll(/"playlistVideoRenderer":\{"videoId":"([\w-]{11})"|"contentId":"([\w-]{11})"/g)].map((m) => m[1] || m[2]);
  const title = ((/<title>([^<]*)<\/title>/.exec(html) || [])[1] || '').replace(/ - YouTube$/, '').replace(/&amp;/g, '&').replace(/&#39;/g, "'").replace(/&quot;/g, '"').trim();
  return { title, ids: [...new Set(ids)].slice(0, 100) };
}

module.exports = { youtubePlaylist, youtubeCategory, AUDIO_MIME, AUDIO_EXT, looksLikeAudio, readAudioInfo, byteRange, serveRange };
