// Durable SQLite storage for Capsa. One file, WAL journal, incremental writes,
// automatic daily backups, and recovery from the newest backup if the file is damaged.
const { DatabaseSync } = require('node:sqlite');
const fs = require('fs');
const path = require('path');

const KEEP_BACKUPS = 14;

class Store {
  constructor(dir, legacyJson, media) {
    this.media = media;
    this.dir = dir;
    // A library made under the old name (mindspace.db) keeps its file name; new libraries are capsa.db.
    this.base = fs.existsSync(path.join(dir, 'mindspace.db')) && !fs.existsSync(path.join(dir, 'capsa.db')) ? 'mindspace' : 'capsa';
    this.file = path.join(dir, `${this.base}.db`);
    this.backupDir = path.join(dir, 'backups');
    fs.mkdirSync(this.backupDir, { recursive: true });
    this.db = this.open();
    this.migrateLegacy(legacyJson);
    this.migrateMedia();
    this.backup();
  }

  // Images used to be stored inline as base64 text. Move them to files so the database stays small and fast
  // however many images you save. Files are written first, so a crash can never lose a picture.
  migrateMedia() {
    if (!this.media) return 0;
    const rows = this.db.prepare(`SELECT id,data FROM items WHERE data LIKE '%"image":"data:%'`).all();
    if (!rows.length) return 0;
    const update = this.db.prepare('UPDATE items SET data=? WHERE id=?'); let moved = 0;
    this.db.exec('BEGIN');
    try {
      for (const r of rows) {
        const it = JSON.parse(r.data), url = this.media.putDataUrl(it.image);
        if (url) { it.image = url; update.run(JSON.stringify(it), r.id); moved++; }
      }
      this.db.exec('COMMIT');
    } catch (e) { this.db.exec('ROLLBACK'); }
    return moved;
  }

  theme() { return this.db.prepare("SELECT value FROM meta WHERE key='theme'").get()?.value || 'light'; }

  stats() {
    const byType = Object.fromEntries(this.db.prepare('SELECT type,COUNT(*) n FROM items GROUP BY type').all().map((r) => [r.type, r.n]));
    let dbBytes = 0; try { dbBytes = fs.statSync(this.file).size; } catch { /* not yet created */ }
    return { byType, total: Object.values(byType).reduce((a, b) => a + b, 0), dbBytes, media: this.media ? this.media.stats() : { files: 0, bytes: 0 } };
  }

  open() {
    const tryOpen = () => {
      const db = new DatabaseSync(this.file);
      try {
        db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL; PRAGMA foreign_keys=ON;');
        if (db.prepare('PRAGMA quick_check').get().quick_check !== 'ok') throw new Error('corrupt');
      } catch (e) { db.close(); throw e; } // release the file handle so Windows lets us move it
      db.exec(`
        CREATE TABLE IF NOT EXISTS items(
          id TEXT PRIMARY KEY, type TEXT NOT NULL, created INTEGER NOT NULL, updated INTEGER NOT NULL,
          pinned INTEGER NOT NULL DEFAULT 0, data TEXT NOT NULL);
        CREATE INDEX IF NOT EXISTS items_created ON items(created DESC);
        CREATE INDEX IF NOT EXISTS items_type ON items(type);
        CREATE TABLE IF NOT EXISTS spaces(id TEXT PRIMARY KEY, name TEXT NOT NULL, rule TEXT NOT NULL, pos INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS deleted(id TEXT PRIMARY KEY, ts INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS meta(key TEXT PRIMARY KEY, value TEXT);`);
      return db;
    };
    try { return tryOpen(); } catch (err) {
      // Damaged file: keep it for inspection, then restore the newest backup (if any).
      if (fs.existsSync(this.file)) fs.renameSync(this.file, `${this.file}.damaged-${Date.now()}`);
      for (const ext of ['-wal', '-shm']) try { fs.rmSync(this.file + ext, { force: true }); } catch {}
      const newest = this.backups()[0];
      if (newest) fs.copyFileSync(path.join(this.backupDir, newest), this.file);
      return tryOpen();
    }
  }

  migrateLegacy(legacyJson) {
    if (!legacyJson || !fs.existsSync(legacyJson)) return;
    if (this.db.prepare('SELECT COUNT(*) n FROM items').get().n > 0) return;
    try {
      const old = JSON.parse(fs.readFileSync(legacyJson, 'utf8'));
      this.write({ upsert: old.items || [], remove: [], spaces: old.spaces || [], deleted: old.deleted || {}, theme: old.theme });
      fs.renameSync(legacyJson, legacyJson + '.migrated');
    } catch { /* leave the legacy file untouched if it cannot be read */ }
  }

  load() {
    const items = this.db.prepare('SELECT data FROM items ORDER BY created DESC').all().map((r) => JSON.parse(r.data));
    const spaces = this.db.prepare('SELECT id,name,rule FROM spaces ORDER BY pos').all().map((r) => ({ ...r }));
    const deleted = Object.fromEntries(this.db.prepare('SELECT id,ts FROM deleted').all().map((r) => [r.id, r.ts]));
    const theme = this.db.prepare("SELECT value FROM meta WHERE key='theme'").get()?.value || 'light';
    let sections = null;
    try { sections = JSON.parse(this.db.prepare("SELECT value FROM meta WHERE key='sections'").get()?.value || 'null'); } catch { /* fall back to defaults */ }
    return { items, spaces, deleted, theme, sections };
  }

  // Applies only what changed, atomically: either the whole change lands or none of it.
  write({ upsert = [], remove = [], spaces, deleted, theme, sections }) {
    const db = this.db;
    db.exec('BEGIN IMMEDIATE');
    try {
      const up = db.prepare(`INSERT INTO items(id,type,created,updated,pinned,data) VALUES(?,?,?,?,?,?)
        ON CONFLICT(id) DO UPDATE SET type=excluded.type, created=excluded.created, updated=excluded.updated, pinned=excluded.pinned, data=excluded.data`);
      for (const it of upsert) {
        if (this.media && typeof it.image === 'string' && it.image.startsWith('data:')) it.image = this.media.putDataUrl(it.image) || it.image;
        up.run(it.id, it.type, it.created, it.updated || it.created, it.pinned ? 1 : 0, JSON.stringify(it));
      }
      const del = db.prepare('DELETE FROM items WHERE id=?');
      for (const id of remove) del.run(id);
      if (deleted) {
        const tomb = db.prepare('INSERT INTO deleted(id,ts) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET ts=MAX(ts,excluded.ts)');
        for (const [id, ts] of Object.entries(deleted)) tomb.run(id, ts);
      }
      if (spaces) {
        db.exec('DELETE FROM spaces');
        const sp = db.prepare('INSERT INTO spaces(id,name,rule,pos) VALUES(?,?,?,?)');
        spaces.forEach((s, i) => sp.run(s.id, s.name, s.rule, i));
      }
      if (sections) db.prepare("INSERT INTO meta(key,value) VALUES('sections',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(JSON.stringify(sections));
      if (theme) db.prepare("INSERT INTO meta(key,value) VALUES('theme',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(theme);
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; }
  }

  backups() { return fs.readdirSync(this.backupDir).filter((f) => /^(mindspace|capsa)-.*\.db$/.test(f)).sort().reverse(); }

  // One consistent snapshot per day (VACUUM INTO is safe while the app is running).
  backup() {
    try {
      const name = `${this.base}-${new Date().toISOString().slice(0, 10)}.db`;
      const target = path.join(this.backupDir, name);
      if (this.db.prepare('SELECT COUNT(*) n FROM items').get().n > 0) {
        // Refresh today's snapshot (written aside, then swapped in, so a crash never leaves a half-written backup).
        const tmp = target + '.tmp'; fs.rmSync(tmp, { force: true });
        this.db.exec(`VACUUM INTO '${tmp.replace(/'/g, "''")}'`);
        fs.renameSync(tmp, target);
      }
      this.backups().slice(KEEP_BACKUPS).forEach((f) => fs.rmSync(path.join(this.backupDir, f), { force: true }));
    } catch { /* a failed backup must never block the app */ }
  }

  close() { this.backup(); try { this.db.exec('PRAGMA wal_checkpoint(TRUNCATE)'); this.db.close(); } catch {} }
}

module.exports = { Store };
