// Durable SQLite storage for Capsa. One file, WAL journal, incremental writes,
// automatic daily backups, and recovery from the newest backup if the file is damaged.
const { DatabaseSync } = require('node:sqlite');
const fs = require('fs');
const path = require('path');

const { saveable } = require('./sanitize');

const KEEP_RECENT = 10;        // the newest snapshots are all kept...
const KEEP_DAYS = 14;          // ...plus the newest one from each of the last two weeks
const SNAPSHOT_EVERY = 3600e3; // at most one snapshot an hour, unless something is about to be deleted
const FORCED_EVERY = 600e3;    // ...and a pre-delete snapshot at most every ten minutes: the first one is the restore point for a whole clean-up session
const SCHEMA_VERSION = 1;      // bump when the table layout changes, and add a step to migrate()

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

  theme() { return this.db.prepare("SELECT value FROM meta WHERE key='theme'").get()?.value || ''; } // '' = never chosen: follow the system

  stats() {
    const byType = Object.fromEntries(this.db.prepare('SELECT type,COUNT(*) n FROM items GROUP BY type').all().map((r) => [r.type, r.n]));
    let dbBytes = 0; try { dbBytes = fs.statSync(this.file).size; } catch { /* not yet created */ }
    return { byType, total: Object.values(byType).reduce((a, b) => a + b, 0), dbBytes, media: this.media ? this.media.stats() : { files: 0, bytes: 0 } };
  }

  open() {
    // A zero-byte or missing library file next to real backups is not a new library. A full disk, a sync tool or antivirus leaves exactly
    // that behind, and SQLite would quietly open it as an empty database. Backups are only ever taken of a library that has items.
    let size = -1; try { size = fs.statSync(this.file).size; } catch { /* missing */ }
    if (size <= 0) {
      const newest = this.backups()[0];
      if (newest) {
        for (const ext of ['-wal', '-shm']) try { fs.rmSync(this.file + ext, { force: true }); } catch { /* nothing left over */ } // a leftover journal must never be replayed onto the restored copy
        fs.copyFileSync(path.join(this.backupDir, newest), this.file);
        this.recovered = { from: newest, damagedCopy: null, reason: size === 0 ? 'empty' : 'missing' };
      }
    }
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
        CREATE TABLE IF NOT EXISTS meta(key TEXT PRIMARY KEY, value TEXT);
        -- Background work still to do for an item (fetch a saved page, ...). One row per item and stage, so asking twice never
        -- doubles the work; written in the same transaction as the item, so a saved item never loses its pending work.
        -- Added without a layout version bump: older versions of Capsa simply ignore this table.
        CREATE TABLE IF NOT EXISTS jobs(item_id TEXT NOT NULL, stage TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'queued',
          tries INTEGER NOT NULL DEFAULT 0, error TEXT, run_after INTEGER NOT NULL DEFAULT 0, updated INTEGER NOT NULL, PRIMARY KEY(item_id, stage));
        CREATE INDEX IF NOT EXISTS jobs_due ON jobs(status, run_after);`);
      // A collection's colour and its hand-picked additions and removals (JSON). A new column, not a new layout version:
      // older versions of Capsa read and write collections without it.
      if (!db.prepare('PRAGMA table_info(spaces)').all().some((c) => c.name === 'extra')) db.exec('ALTER TABLE spaces ADD COLUMN extra TEXT');
      this.migrate(db);
      return db;
    };
    try { return tryOpen(); } catch (err) {
      if (err && err.code === 'NEWER_LAYOUT') throw err; // not damaged: just newer than this app. Never move it aside or replace it with a backup.
      if (!Store.isCorruption(err)) throw err; // locked by another program, no permission, disk error...: the file is fine, so never swap it for an older copy
      // Damaged file: keep it for inspection, then restore the newest backup (if any).
      const stamp = Date.now();
      if (fs.existsSync(this.file)) fs.renameSync(this.file, `${this.file}.damaged-${stamp}`);
      for (const ext of ['-wal', '-shm']) try { fs.rmSync(this.file + ext, { force: true }); } catch {}
      const newest = this.backups()[0];
      if (newest) fs.copyFileSync(path.join(this.backupDir, newest), this.file);
      this.recovered = { from: newest || null, damagedCopy: `${this.file}.damaged-${stamp}`, reason: 'damaged' }; // the app tells the user what happened
      return tryOpen();
    }
  }

  // SQLite says a file is damaged with "database disk image is malformed" (11) or "file is not a database" (26); our own quick_check
  // raises 'corrupt'. Anything else (busy, locked, permission, I/O) is a problem with reaching the file, not with the file.
  static isCorruption(err) {
    const msg = String(err && err.message || '');
    return msg === 'corrupt' || /malformed|not a database|disk image|corrupt/i.test(msg) || [11, 26].includes(err && err.errcode);
  }

  // Database layout version (PRAGMA user_version). A newer file than this app understands is refused, never silently damaged.
  migrate(db) {
    const v = db.prepare('PRAGMA user_version').get().user_version;
    if (v > SCHEMA_VERSION) { db.close(); const e = new Error(`This library was made by a newer version of Capsa (layout ${v}). Update Capsa to open it.`); e.code = 'NEWER_LAYOUT'; throw e; }
    // if (v < 2) { db.exec('ALTER TABLE ...'); }   <- future layout changes go here, one step per version
    if (v < SCHEMA_VERSION) db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`);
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
    const items = [];
    for (const r of this.db.prepare('SELECT data FROM items ORDER BY created DESC').all()) { try { items.push(JSON.parse(r.data)); } catch { /* one unreadable row must not hide the rest */ } }
    const spaces = this.db.prepare('SELECT id,name,rule,extra FROM spaces ORDER BY pos').all().map(({ extra, ...r }) => {
      let x = null; try { x = extra ? JSON.parse(extra) : null; } catch { /* a damaged extra is ignored */ }
      return x && typeof x === 'object' ? { ...r, ...spaceExtra(x) } : { ...r };
    });
    const deleted = Object.fromEntries(this.db.prepare('SELECT id,ts FROM deleted').all().map((r) => [r.id, r.ts]));
    const theme = this.db.prepare("SELECT value FROM meta WHERE key='theme'").get()?.value || null;
    let sections = null;
    try { sections = JSON.parse(this.db.prepare("SELECT value FROM meta WHERE key='sections'").get()?.value || 'null'); } catch { /* fall back to defaults */ }
    return { items, spaces, deleted, theme, sections };
  }

  // Applies only what changed, atomically: either the whole change lands or none of it.
  write({ upsert = [], remove = [], spaces, deleted, theme, sections, jobs = [] }) {
    const db = this.db;
    if (remove.length >= 10) this.backup({ force: true }); // a copy of the library as it is right now, before a bulk delete
    db.exec('BEGIN IMMEDIATE');
    try {
      const up = db.prepare(`INSERT INTO items(id,type,created,updated,pinned,data) VALUES(?,?,?,?,?,?)
        ON CONFLICT(id) DO UPDATE SET type=excluded.type, created=excluded.created, updated=excluded.updated, pinned=excluded.pinned, data=excluded.data`);
      this.skipped = 0;
      for (const it of upsert) {
        if (!saveable(it)) { this.skipped++; continue; } // an item with no id or no real timestamps is never stored
        try {
          if (this.media && typeof it.image === 'string' && it.image.startsWith('data:')) it.image = this.media.putDataUrl(it.image) || it.image;
          up.run(it.id, String(it.type), it.created, it.updated || it.created, it.pinned ? 1 : 0, JSON.stringify(it));
        } catch { this.skipped++; } // one unsaveable item must not stop everything else from being saved
      }
      const del = db.prepare('DELETE FROM items WHERE id=?'), delJobs = db.prepare('DELETE FROM jobs WHERE item_id=?');
      for (const id of remove) { del.run(id); delJobs.run(id); }
      this.applyJobs(Array.isArray(jobs) ? jobs : []);
      if (deleted) {
        const tomb = db.prepare('INSERT INTO deleted(id,ts) VALUES(?,?) ON CONFLICT(id) DO UPDATE SET ts=MAX(ts,excluded.ts)');
        for (const [id, ts] of Object.entries(deleted)) if (Number.isFinite(ts)) tomb.run(id, ts);
      }
      if (spaces) {
        db.exec('DELETE FROM spaces');
        const sp = db.prepare('INSERT INTO spaces(id,name,rule,pos,extra) VALUES(?,?,?,?,?)');
        spaces.forEach((s, i) => { if (s && s.id != null) { const x = spaceExtra(s); sp.run(String(s.id), String(s.name ?? ''), String(s.rule ?? ''), i, Object.keys(x).length ? JSON.stringify(x) : null); } }); // a damaged collection is repaired, never a reason to refuse the whole save
      }
      if (sections) db.prepare("INSERT INTO meta(key,value) VALUES('sections',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(JSON.stringify(sections));
      if (theme) db.prepare("INSERT INTO meta(key,value) VALUES('theme',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value").run(theme);
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; }
  }

  // Job changes: { item, stage, op: 'add' | 'done' | 'fail', error }. Unknown or malformed entries are ignored.
  // A failed job is retried later (30 s, 1 min, 2 min ... up to 6 h); after MAX_TRIES it stays as 'failed' with its error.
  applyJobs(list) {
    const now = Date.now(), db = this.db;
    const add = db.prepare(`INSERT INTO jobs(item_id,stage,status,tries,error,run_after,updated) VALUES(?,?,'queued',0,NULL,0,?)
      ON CONFLICT(item_id,stage) DO UPDATE SET status='queued', tries=0, error=NULL, run_after=0, updated=excluded.updated`);
    const done = db.prepare('DELETE FROM jobs WHERE item_id=? AND stage=?');
    const fail = db.prepare(`UPDATE jobs SET tries=tries+1, error=?, updated=?, status=CASE WHEN tries+1>=? THEN 'failed' ELSE 'queued' END,
      run_after=?+MIN(21600000, 30000*(1<<MIN(tries,10))) WHERE item_id=? AND stage=?`);
    for (const j of list) {
      if (!j || typeof j.item !== 'string' || !/^[\w-]{1,40}$/.test(String(j.stage))) continue;
      if (j.op === 'add') add.run(j.item, j.stage, now);
      else if (j.op === 'done') done.run(j.item, j.stage);
      else if (j.op === 'fail') fail.run(String(j.error || 'failed').slice(0, 300), now, Store.MAX_TRIES, now, j.item, j.stage);
    }
  }
  // Jobs ready to run now, oldest first, plus when the next waiting one is due (ms since epoch, or null).
  dueJobs(limit = 20) {
    const now = Date.now();
    const due = this.db.prepare("SELECT item_id AS item, stage, tries FROM jobs WHERE status='queued' AND run_after<=? ORDER BY updated LIMIT ?").all(now, limit).map((r) => ({ ...r }));
    const next = this.db.prepare("SELECT MIN(run_after) AS t FROM jobs WHERE status='queued' AND run_after>?").get(now).t ?? null;
    return { due, next };
  }
  // Retry everything that is waiting right away (the network came back).
  wakeJobs() { this.db.prepare("UPDATE jobs SET run_after=0 WHERE status='queued'").run(); }
  jobStats() { return this.db.prepare('SELECT stage, status, COUNT(*) AS n FROM jobs GROUP BY stage, status').all().map((r) => ({ ...r })); }

  // Snapshot files, newest first (by time written, not by name).
  backups() {
    return fs.readdirSync(this.backupDir).filter((f) => /^(mindspace|capsa)-.*\.db$/.test(f))
      .map((f) => { let t = 0; try { t = fs.statSync(path.join(this.backupDir, f)).mtimeMs; } catch { /* vanished */ } return { f, t }; })
      .sort((x, y) => y.t - x.t || (x.f < y.f ? 1 : -1)).map((x) => x.f);
  }

  // A consistent snapshot (VACUUM INTO is safe while the app runs). Each one gets its own file, so a bad change
  // never overwrites the last good copy; a new one is made at most once an hour, or at once before a bulk delete.
  backup({ force = false } = {}) {
    try {
      const count = this.db.prepare('SELECT COUNT(*) n FROM items').get().n;
      if (count > 0) {
        const newest = this.backups()[0];
        const age = newest ? Date.now() - fs.statSync(path.join(this.backupDir, newest)).mtimeMs : Infinity;
        const forcedAge = Date.now() - (this.lastForced || 0);
        if ((force && forcedAge >= FORCED_EVERY) || age >= SNAPSHOT_EVERY) {
          if (force) this.lastForced = Date.now();
          const stamp = new Date().toISOString().replace(/[-:.]/g, '').replace('T', '-').slice(0, 18); // 20261213-141530123 (milliseconds, so two snapshots never share a name)
          let target = path.join(this.backupDir, `${this.base}-${stamp}.db`);
          for (let n = 2; fs.existsSync(target); n++) target = path.join(this.backupDir, `${this.base}-${stamp}-${n}.db`);
          const tmp = target + '.tmp';
          fs.rmSync(tmp, { force: true });
          this.db.exec(`VACUUM INTO '${tmp.replace(/'/g, "''")}'`); // written aside, then swapped in, so a crash never leaves a half-written backup
          fs.renameSync(tmp, target);
        }
      }
      this.prune();
    } catch { /* a failed backup must never block the app */ }
  }

  prune() {
    const all = this.backups(), keep = new Set(all.slice(0, KEEP_RECENT)), seenDay = new Set();
    const cutoff = Date.now() - KEEP_DAYS * 864e5;
    for (const f of all) {
      let t = 0; try { t = fs.statSync(path.join(this.backupDir, f)).mtimeMs; } catch { continue; }
      const day = new Date(t).toISOString().slice(0, 10);
      if (t >= cutoff && !seenDay.has(day)) { seenDay.add(day); keep.add(f); }
    }
    all.filter((f) => !keep.has(f)).forEach((f) => fs.rmSync(path.join(this.backupDir, f), { force: true }));
  }

  // Names of every picture and PDF that some item refers to (including items in the Trash).
  referencedMedia() {
    const names = new Set();
    const stmt = this.db.prepare('SELECT data FROM items');
    for (const r of (typeof stmt.iterate === 'function' ? stmt.iterate() : stmt.all())) for (const m of r.data.matchAll(/mind-media:\/\/f\/([\w.-]+)/g)) names.add(m[1]);
    return names;
  }

  close() { this.backup(); try { this.db.exec('PRAGMA wal_checkpoint(TRUNCATE)'); this.db.close(); } catch {} }
}

// The optional parts of a collection, cleaned: a colour, and lists of item ids added or removed by hand.
function spaceExtra(s) {
  const out = {}, ids = (v) => (Array.isArray(v) ? [...new Set(v.filter((x) => typeof x === 'string' && x.length <= 200))].slice(0, 20000) : []);
  if (typeof s.color === 'string' && /^#[0-9a-f]{6}$/i.test(s.color)) out.color = s.color;
  const inc = ids(s.include), exc = ids(s.exclude);
  if (inc.length) out.include = inc; if (exc.length) out.exclude = exc;
  return out;
}
Store.MAX_TRIES = 8;
module.exports = { Store };
