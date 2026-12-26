// Image storage on disk. Files are named by content hash, so the same picture is only ever stored once,
// and they are served to the UI through the mind-media:// protocol. Files are only ever deleted by the explicit "remove unused" action.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp', 'image/svg+xml': 'svg', 'image/avif': 'avif', 'image/bmp': 'bmp' };
const MIME = Object.fromEntries(Object.entries(EXT).map(([m, e]) => [e, m]));
MIME.pdf = 'application/pdf'; // PDFs live here too (same content-hash naming), but are never treated as images
Object.assign(MIME, require('./audio').AUDIO_MIME); // and so do songs
const PREFIX = 'mind-media://f/';

// A picture's size in pixels, read from its first bytes only (nothing is decoded). null when the format is not one of these.
// Opening a picture costs about 4 bytes per pixel, so a small file can still need gigabytes: a 279 KB PNG of 16,000 x 16,000 needs about 1 GB,
// enough to kill the window on a normal computer. Pictures above MAX_PIXELS are refused before anything tries to open them.
const MAX_PIXELS = 150e6; // about 12,000 x 12,000: bigger than any camera makes, and about 600 MB to open
function imageSize(b) {
  try {
    if (b.length > 24 && b.readUInt32BE(0) === 0x89504e47 && b.toString('latin1', 12, 16) === 'IHDR') return { w: b.readUInt32BE(16), h: b.readUInt32BE(20) };
    if (b.length > 10 && b.toString('latin1', 0, 3) === 'GIF') return { w: b.readUInt16LE(6), h: b.readUInt16LE(8) };
    if (b.length > 26 && b[0] === 0x42 && b[1] === 0x4d) return { w: Math.abs(b.readInt32LE(18)), h: Math.abs(b.readInt32LE(22)) };
    if (b.length > 30 && b.toString('latin1', 0, 4) === 'RIFF' && b.toString('latin1', 8, 12) === 'WEBP') {
      const kind = b.toString('latin1', 12, 16);
      if (kind === 'VP8X') return { w: 1 + b.readUIntLE(24, 3), h: 1 + b.readUIntLE(27, 3) };
      if (kind === 'VP8L') { const v = b.readUInt32LE(21); return { w: 1 + (v & 0x3fff), h: 1 + ((v >> 14) & 0x3fff) }; }
      if (kind === 'VP8 ') return { w: b.readUInt16LE(26) & 0x3fff, h: b.readUInt16LE(28) & 0x3fff };
      return null;
    }
    if (b.length > 4 && b[0] === 0xff && b[1] === 0xd8) { // JPEG: walk the segments to the frame header
      let i = 2;
      while (i + 9 < b.length) {
        if (b[i] !== 0xff) { i++; continue; }
        const m = b[i + 1];
        if (m === 0xff) { i++; continue; }
        if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) return { h: b.readUInt16BE(i + 5), w: b.readUInt16BE(i + 7) };
        if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { i += 2; continue; }
        i += 2 + b.readUInt16BE(i + 2);
      }
    }
  } catch { /* a cut-off header: size unknown */ }
  return null;
}
const tooBig = (buf) => { const s = imageSize(buf); return s && s.w * s.h > MAX_PIXELS ? s : null; };

// Shown in place of a stored picture that is too large to open (one that got in before this limit existed, or arrived by sync or a backup).
const TOO_BIG_SVG = (s) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 400 300"><rect width="400" height="300" fill="#2a2523"/><text x="200" y="140" fill="#d9cfc7" font-family="Georgia,serif" font-style="italic" font-size="22" text-anchor="middle">Too large to show</text><text x="200" y="175" fill="#9a8f87" font-family="sans-serif" font-size="15" text-anchor="middle">${s.w} x ${s.h} pixels. The file is kept.</text></svg>`;

class Media {
  constructor(dir) { this.dir = dir; this.bigCache = new Map(); fs.mkdirSync(dir, { recursive: true }); }

  // {w, h} when a stored picture is above the limit, else null. Reads the first 256 KB only. Files are named after their content,
  // so a name always means the same picture and the answer can be remembered.
  oversize(name) {
    if (this.bigCache.has(name)) return this.bigCache.get(name);
    let r = null;
    try {
      const file = this.path(name);
      if (file && !/\.(pdf|svg)$/i.test(file)) { const fd = fs.openSync(file, 'r'); try { const buf = Buffer.alloc(262144), n = fs.readSync(fd, buf, 0, buf.length, 0); r = tooBig(buf.subarray(0, n)); } finally { fs.closeSync(fd); } }
    } catch { /* unreadable: treated as normal, the open itself will fail the usual way */ }
    this.bigCache.set(name, r); return r;
  }

  put(buf, ext) {
    if (ext !== 'pdf') { const big = tooBig(buf); if (big) { const e = new Error(`picture too large (${big.w} x ${big.h})`); e.tooBig = big; throw e; } }
    const name = `${crypto.createHash('sha256').update(buf).digest('hex').slice(0, 40)}.${ext}`;
    const file = path.join(this.dir, name);
    let ok = false; try { ok = fs.statSync(file).size === buf.length; } catch { /* not stored yet */ }
    if (!ok) { const tmp = `${file}.part`; fs.writeFileSync(tmp, buf); fs.renameSync(tmp, file); } // written aside, then swapped in: a crash never leaves half a picture under its real name (a short one found here is replaced)
    return PREFIX + name;
  }

  // Copy a (possibly huge) file in without loading it into memory. Same content is only ever stored once.
  async putFile(src, ext) {
    const hash = await new Promise((res, rej) => {
      const h = crypto.createHash('sha256');
      fs.createReadStream(src).on('data', (d) => h.update(d)).on('end', () => res(h.digest('hex').slice(0, 40))).on('error', rej);
    });
    const dest = path.join(this.dir, `${hash}.${ext}`), existed = fs.existsSync(dest);
    if (!existed) { const tmp = `${dest}.part`; await fs.promises.copyFile(src, tmp); await fs.promises.rename(tmp, dest); } // never leaves a half-copied file under the real name
    return { url: `${PREFIX}${hash}.${ext}`, existed, size: fs.statSync(dest).size };
  }

  putDataUrl(url) {
    const m = /^data:([\w/+.-]+)(;base64)?,([\s\S]*)$/.exec(url || '');
    const ext = m && EXT[m[1]];
    if (!ext) return null;
    try { return this.put(m[2] ? Buffer.from(m[3], 'base64') : Buffer.from(decodeURIComponent(m[3])), ext); } catch { return null; }
  }

  // Resolves a file name to a path inside the media folder, or null (blocks path tricks like ..\..)
  path(name) { const n = path.basename(name || ''); return /^[\w-][\w.-]*$/.test(n) ? path.join(this.dir, n) : null; } // "." and ".." are not file names

  toDataUrl(url) {
    if (!String(url).startsWith(PREFIX)) return url;
    const file = this.path(url.slice(PREFIX.length));
    if (!file || !fs.existsSync(file)) return url;
    return `data:${MIME[path.extname(file).slice(1)] || 'application/octet-stream'};base64,${fs.readFileSync(file).toString('base64')}`;
  }

  names() { return fs.readdirSync(this.dir).filter((f) => /^[\w-][\w.-]*$/.test(f) && !f.endsWith('.part')); }

  // Files no item refers to any more. `minAgeDays` keeps anything recent (a picture just added, an import in progress).
  unused(referenced, minAgeDays = 7) {
    const cutoff = Date.now() - minAgeDays * 864e5, out = [];
    for (const n of this.names()) {
      if (referenced.has(n)) continue;
      try { const st = fs.statSync(path.join(this.dir, n)); if (st.isFile() && st.mtimeMs < cutoff) out.push({ name: n, size: st.size }); } catch { /* vanished */ }
    }
    return out;
  }
  remove(list) { let bytes = 0, files = 0; for (const { name, size } of list) { try { fs.rmSync(path.join(this.dir, name)); bytes += size; files++; } catch { /* already gone */ } } return { files, bytes }; }

  stats() {
    let bytes = 0; const names = this.names();
    names.forEach((n) => { try { bytes += fs.statSync(path.join(this.dir, n)).size; } catch { /* file vanished */ } });
    return { files: names.length, bytes };
  }

  // Copy any files the other folder lacks (used for sync between devices).
  mirrorTo(otherDir) { fs.mkdirSync(otherDir, { recursive: true }); this.names().forEach((n) => { const t = path.join(otherDir, n); if (!fs.existsSync(t)) fs.copyFileSync(path.join(this.dir, n), t); }); }
  mirrorFrom(otherDir) { // only picture and PDF files with plain names are accepted from a sync folder (nothing else is ever copied in)
    if (!fs.existsSync(otherDir)) return;
    fs.readdirSync(otherDir).filter((f) => /^[\w-]+\.(png|jpg|gif|webp|svg|avif|bmp|pdf)$/i.test(f)).forEach((n) => {
      const t = path.join(this.dir, n), from = path.join(otherDir, n);
      try {
        const st = fs.lstatSync(from); // lstat: a shortcut (symlink) planted in a shared folder is never followed
        if (fs.existsSync(t) || !st.isFile() || st.size >= 500e6) return;
        const part = `${t}.part`; fs.copyFileSync(from, part);
        const want = /^([0-9a-f]{40})\./.exec(n); // files are named after their own content, so a file that does not match its name is not what it claims to be
        if (want && crypto.createHash('sha256').update(fs.readFileSync(part)).digest('hex').slice(0, 40) !== want[1]) { fs.rmSync(part, { force: true }); return; }
        fs.renameSync(part, t);
      } catch { /* unreadable file: skip it */ }
    });
  }
}

module.exports = { Media, EXT, MIME, PREFIX, imageSize, tooBig, MAX_PIXELS, TOO_BIG_SVG };
