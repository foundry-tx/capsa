// Image storage on disk. Files are named by content hash, so the same picture is only ever stored once,
// and they are served to the UI through the mind-media:// protocol. Files are only ever deleted by the explicit "remove unused" action.
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const EXT = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp', 'image/svg+xml': 'svg', 'image/avif': 'avif', 'image/bmp': 'bmp' };
const MIME = Object.fromEntries(Object.entries(EXT).map(([m, e]) => [e, m]));
MIME.pdf = 'application/pdf'; // PDFs live here too (same content-hash naming), but are never treated as images
const PREFIX = 'mind-media://f/';

class Media {
  constructor(dir) { this.dir = dir; fs.mkdirSync(dir, { recursive: true }); }

  put(buf, ext) {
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

module.exports = { Media, EXT, MIME, PREFIX };
