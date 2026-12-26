const ai = require('./ai');
const { app, BrowserWindow, ipcMain, net, shell, nativeTheme, dialog, globalShortcut, clipboard, safeStorage, protocol, session } = require('electron');
const crypto = require('crypto');
const cp = require('child_process');
const path = require('path');
const fs = require('fs');
const { Readable } = require('stream');

const { Store } = require('./store');
const { sanitizeData, sanitizeItem } = require('./sanitize');
const { Media, EXT, MIME, TOO_BIG_SVG } = require('./media');
const { musicLink, spotifyTracks, appleTracks } = require('./renderer/services');
const { AUDIO_EXT, AUDIO_MIME, looksLikeAudio, readAudioInfo, serveRange, youtubeCategory, youtubePlaylist } = require('./audio');
const { scan } = require('./importers');
const ocr = require('./ocr');
const { pathToFileURL, fileURLToPath } = require('url');
const { meta, titleOf, readerText, decodeHtml } = require('./html-meta');
const { checkUrl, privateHost } = require('./netguard');
const { parseEntity, repoFromUrl, arxivId, parseLd, parseVideo, parsePrice, parseAuthorDate, readingMinutes, videoFromUrl, VIDEO_FILE } = require('./detect-web');

// A small log file next to the settings (capsa.log, kept under 1 MB). With many people running the app, "it just closed" or "it did nothing"
// is only fixable if the reason was written down somewhere they can send.
const logFile = () => path.join(app.getPath('userData'), 'capsa.log');
function log(...parts) {
  try {
    const f = logFile(); try { if (fs.statSync(f).size > 1e6) fs.renameSync(f, f + '.old'); } catch { /* no log yet */ }
    fs.appendFileSync(f, `${new Date().toISOString()} ${parts.map((x) => (x && x.stack) || String(x)).join(' ')}\n`);
  } catch { /* logging must never cause a problem of its own */ }
}
let lastCrashBox = 0;
process.on('uncaughtException', (e) => {
  log('uncaught exception:', e);
  if (app.isReady() && Date.now() - lastCrashBox > 60e3) { lastCrashBox = Date.now(); dialog.showErrorBox('Capsa ran into a problem', `${String((e && e.message) || e).slice(0, 300)}\n\nYour library is safe. Details were written to:\n${logFile()}`); }
});
process.on('unhandledRejection', (e) => log('unhandled rejection:', e));

// The app used to be called Mindspace. If settings from that version exist (sync folder, encrypted AI key), keep using them
// instead of starting over. Must run before the app is ready.
try {
  const base = app.getPath('appData'), old = path.join(base, 'Mindspace');
  if (!fs.existsSync(path.join(base, 'Capsa')) && fs.existsSync(old)) app.setPath('userData', old);
} catch { /* fresh install: use the default location */ }


/* =====================================================================
   Security. The window is locked to the app's own page, only that page can talk to the main process,
   links open in the browser only if they are web links, and nothing from outside is trusted as-is.
   ===================================================================== */
const APP_INDEX = path.join(__dirname, 'renderer', 'index.html');
const fromApp = (url) => { // is this the app's own page (and nothing else)?
  try { const u = new URL(String(url)); return u.protocol === 'file:' && path.resolve(fileURLToPath(u)).toLowerCase() === path.resolve(APP_INDEX).toLowerCase(); } catch { return false; }
};
const trustedEvent = (e) => { const f = e.senderFrame; return !!f && f === e.sender.mainFrame && fromApp(f.url); };
for (const kind of ['handle', 'on']) { // every command is refused unless it comes from the app's own window
  const orig = ipcMain[kind].bind(ipcMain);
  ipcMain[kind] = (channel, fn) => orig(channel, (e, ...args) => {
    if (!trustedEvent(e)) { if (kind === 'on') { e.returnValue = false; return; } throw new Error('blocked'); }
    return fn(e, ...args);
  });
}
const httpUrl = (u) => { try { const x = new URL(String(u)); return x.protocol === 'http:' || x.protocol === 'https:' ? x : null; } catch { return null; } };
// Which browser opens links: the system's default browser, or a program you pick.
const IS_MAC = process.platform === 'darwin', IS_WIN = process.platform === 'win32';
// A browser you pick must be a real program: an .exe on Windows, an .app on a Mac, an executable file on Linux.
const validExe = (p) => {
  try {
    p = String(p || ''); if (isUnc(p) || !path.isAbsolute(p)) return false;
    const st = fs.statSync(p);
    if (IS_WIN) return /\.exe$/i.test(p) && st.isFile();
    if (IS_MAC) return /\.app$/i.test(p) && st.isDirectory();
    fs.accessSync(p, fs.constants.X_OK); return st.isFile();
  } catch { return false; }
};
function browserChoice() {
  const s = readSettings();
  if (s.browser === 'custom' && validExe(s.browserPath)) return { mode: 'custom', exe: s.browserPath };
  return { mode: 'system', exe: '' }; // 'auto' (an older setting) and anything unknown mean the system default
}
function safeOpenExternal(url) { // only web links ever reach the operating system (never file:, smb:, ms-*: or program links)
  const u = httpUrl(url); if (!u || u.href.length > 4096) return false;
  const { exe } = browserChoice();
  if (exe) { // the chosen browser gets the address as its only argument (no shell, so nothing in a link can run as a command)
    try { const child = IS_MAC ? cp.spawn('/usr/bin/open', ['-a', exe, u.href], { detached: true, stdio: 'ignore' }) : cp.spawn(exe, [u.href], { detached: true, stdio: 'ignore' }); child.on('error', () => shell.openExternal(u.href)); child.unref(); return true; } catch { /* fall back to the system browser */ }
  }
  shell.openExternal(u.href); return true;
}
const isUnc = (p) => /^[\/]{2}/.test(String(p)); // network paths would send the user's Windows login to another computer
const LOCAL_VIDEO_EXT = new Set(['.mp4', '.webm', '.mov', '.m4v', '.mkv', '.avi']);
const isLocalVideo = (p) => { // a real, absolute, local video file, judged by its true extension (not by tricks like "a.mp4#x.exe")
  try { p = String(p); return !isUnc(p) && path.isAbsolute(p) && LOCAL_VIDEO_EXT.has(path.extname(p).toLowerCase()) && fs.statSync(p).isFile(); } catch { return false; }
};
const ALLOWED_PERMISSIONS = new Set(['notifications', 'clipboard-sanitized-write', 'fullscreen']);
app.on('web-contents-created', (_e, wc) => {
  wc.on('will-navigate', (ev, url) => { if (!fromApp(url)) ev.preventDefault(); }); // the window can never be steered to a website
  wc.on('will-redirect', (ev) => ev.preventDefault());
  wc.on('will-attach-webview', (ev) => ev.preventDefault());
  wc.setWindowOpenHandler(({ url }) => { safeOpenExternal(url); return { action: 'deny' }; });
  if (app.isPackaged) wc.on('devtools-opened', () => wc.closeDevTools());
});
const readCapped = async (res, max, truncate = false) => { // reads a download, giving up (or cutting it off) past `max` bytes
  if (!res.body) return Buffer.alloc(0);
  if (!truncate && (+res.headers.get('content-length') || 0) > max) return null;
  const chunks = []; let n = 0; const rd = res.body.getReader();
  for (;;) {
    const { done, value } = await rd.read(); if (done) break;
    n += value.length; if (n > max) { try { await rd.cancel(); } catch { /* already closed */ } if (truncate) { chunks.push(value.subarray(0, value.length - (n - max))); break; } return null; }
    chunks.push(value);
  }
  return Buffer.concat(chunks);
};
const FETCH_MS = 25000;
const UA = { 'user-agent': 'Mozilla/5.0 Capsa/1.0' };
// Data arriving from a sync folder or a backup file is checked before the app trusts it.
function cleanData(d) { // data from a sync folder or a backup file: every field is checked before it is trusted
  return sanitizeData(d, { httpUrl, isLocalVideo, remoteImages: false });
}
const readJsonFile = (f, max = 1e9) => { if (fs.statSync(f).size > max) throw new Error('file too large'); return JSON.parse(fs.readFileSync(f, 'utf8')); };

// Windows can wrongly judge a frameless window as covered and stop painting it (lists stop loading, updates freeze).
// Turning that check off keeps the window live whenever it is on screen.
app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion');

// Images live as files on disk and are served to the UI through this private scheme.
protocol.registerSchemesAsPrivileged([
  { scheme: 'mind-media', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } }, // "stream" lets songs play
  { scheme: 'mind-local', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true } },
  { scheme: 'mind-model', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } },
  { scheme: 'mind-pdf', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } },
  { scheme: 'mind-ai', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } },
]);
// The PDF reader (pdf.js) ships inside the app; this serves just its own files (code, fonts, character maps) to the window.
const pdfjsDir = path.join(__dirname, 'renderer', 'vendor', 'pdfjs');
const PDFJS_MIME = { '.css': 'text/css', '.svg': 'image/svg+xml', '.gif': 'image/gif', '.mjs': 'text/javascript', '.js': 'text/javascript', '.wasm': 'application/wasm', '.bcmap': 'application/octet-stream', '.pfb': 'application/octet-stream', '.ttf': 'font/ttf', '.icc': 'application/octet-stream' };
// The people/object detection models ship inside the app; this serves just those files (nothing else) to the window.
const modelDir = path.join(__dirname, 'renderer', 'vendor', 'human', 'models');
// Smart search and text reading (CLIP, MiniLM, PaddleOCR) ship inside the app; this serves just those files to the window's background workers.
const aiDir = path.join(__dirname, 'renderer', 'vendor', 'ai');
const AI_MIME = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.txt': 'text/plain', '.onnx': 'application/octet-stream', '.wasm': 'application/wasm' };
// Local videos you choose are streamed through this scheme (with seeking), so thumbnails can be read from them.
// Only files you picked or dropped are served, and only if they are real video files.
const localVideos = new Map();

// Your data lives in Documents/Capsa, outside the app folder, so updating, moving or reinstalling the app never touches it.
// The app used to be called Mindspace: a library that already exists in Documents/Mindspace keeps being used as it is.
let store, media;
// A live database file must not sit in a folder that OneDrive, Dropbox and similar services copy while the app writes to it (they lock files and
// make "conflicted copies" of the journal, which can corrupt the library). On Windows, OneDrive often takes over Documents by default. So a NEW
// library goes to the app's own data folder when Documents looks synced; an existing library never moves. (iCloud's "Desktop & Documents" on a
// Mac keeps the normal path and cannot be recognised from it.)
const SYNCED_FOLDER = /(onedrive|dropbox|icloud|mobile documents|google ?drive|nextcloud|owncloud|pcloud|mega(?:sync)?|sync\.com|box sync)/i;
const dataDir = () => {
  const docs = app.getPath('documents'), fresh = path.join(docs, 'Capsa'), old = path.join(docs, 'Mindspace'), local = path.join(app.getPath('userData'), 'library');
  if (fs.existsSync(fresh)) return fresh;
  if (fs.existsSync(old)) return old;
  if (fs.existsSync(local)) return local;
  return SYNCED_FOLDER.test(docs) ? local : fresh;
};
const dbFile = () => (store ? store.file : path.join(dataDir(), 'capsa.db'));

// Window controls and background follow the saved theme from the very first frame (no light flash in dark mode).
const themeColors = (dark) => (dark ? { color: '#111214', symbolColor: '#f3f3f4' } : { color: '#F9FAFC', symbolColor: '#000000' });
function createWindow() {
  let dark = nativeTheme.shouldUseDarkColors; try { const t = store.theme(); if (t) dark = t === 'dark'; } catch { /* first run: follow the system */ }
  const win = new BrowserWindow({
    width: 1280, height: 860, minWidth: 760, minHeight: 520,
    backgroundColor: dark ? '#111214' : '#F9FAFC', title: 'Capsa', autoHideMenuBar: true,
    icon: path.join(__dirname, 'build', IS_WIN ? 'icon.ico' : 'icon.png'),
    titleBarStyle: 'hidden',
    // Mac keeps its own red/yellow/green buttons (placed inside the top bar); Windows and Linux draw themed controls on the right.
    ...(IS_MAC ? { trafficLightPosition: { x: 20, y: 24 } } : { titleBarOverlay: { ...themeColors(dark), height: 40 } }),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, nodeIntegration: false, sandbox: true, webSecurity: true, webviewTag: false, allowRunningInsecureContent: false, navigateOnDragDrop: false },
  });
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'));
  // If the window's page is killed (memory ran out, a bad file), bring it back with the library as saved, instead of leaving a blank window.
  let crashes = [];
  win.webContents.on('render-process-gone', (_e, d) => {
    log('window process stopped:', d.reason, 'code', d.exitCode);
    if (d.reason === 'clean-exit' || win.isDestroyed()) return;
    const now = Date.now(); crashes = crashes.filter((t) => now - t < 60000); crashes.push(now);
    if (crashes.length > 3) { dialog.showMessageBox(win, { type: 'error', message: 'Capsa keeps stopping', detail: `The window stopped ${crashes.length} times in a minute (${d.reason}), so Capsa will not restart it again. Your library is safe. Close Capsa and open it again. If this keeps happening, close other programs to free memory.` }); return; }
    win.webContents.reload();
  });
}

ipcMain.handle('db:load', () => { // repair anything damaged on the way in, so one bad item can never blank the library
  const d = store.load();
  d.items = d.items.map((i) => sanitizeItem(i, { httpUrl, isLocalVideo, remoteImages: true })).filter(Boolean);
  return d;
});
ipcMain.handle('db:save', (_e, change) => { try { store.write(change); } catch (e) { log('save failed:', e); throw e; } if (store.skipped) log(`save skipped ${store.skipped} item(s) that could not be stored`); return true; });
ipcMain.handle('jobs:due', () => store.dueJobs());
ipcMain.handle('jobs:wake', () => { store.wakeJobs(); return true; });
ipcMain.handle('jobs:stats', () => store.jobStats());
ipcMain.on('db:saveSync', (e, change) => { try { store.write(change); e.returnValue = true; } catch { e.returnValue = false; } });
ipcMain.handle('db:reveal', () => { shell.showItemInFolder(dbFile()); return true; });
ipcMain.handle('open:external', (_e, url) => safeOpenExternal(url));
ipcMain.handle('theme:set', (_e, mode) => {
  nativeTheme.themeSource = mode;
  try { if (!IS_MAC) mainWin()?.setTitleBarOverlay({ ...themeColors(mode === 'dark'), height: 40 }); } catch { /* overlay not available on this platform */ }
  return true;
});

// Keep a permanent local copy of a link's thumbnail so it never rots when the website changes.
async function cacheImage(url) {
  try {
    if (!httpUrl(url)) return url;
    if (!(await checkUrl(url)).ok) return ''; // a page can name any address for its picture: never one on this computer or its network
    const r = await net.fetch(url, { headers: UA, signal: AbortSignal.timeout(FETCH_MS) });
    if (r.url && r.url !== url && !(await checkUrl(r.url)).ok) return '';
    const type = (r.headers.get('content-type') || '').split(';')[0].trim().toLowerCase();
    if (!r.ok || !EXT[type]) return url;
    const buf = await readCapped(r, 40e6);
    return buf && buf.length > 0 ? media.put(buf, EXT[type]) : url;
  } catch (e) { return e && e.tooBig ? '' : url; } // a picture too large to open safely is left out; the page itself is still saved
}

/* ---------- page screenshot (for links whose page names no picture) ----------
   A hidden, sandboxed window in its own in-memory session: no access to Capsa, no downloads, no pop-ups, no permissions,
   no sound, and no requests to this computer or its network. Cookie and consent banners are hidden with CSS (never
   accepted). Storage is wiped after every shot, and only one page is open at a time. */
const SHOT_CSS = `#onetrust-consent-sdk,#onetrust-banner-sdk,#CybotCookiebotDialog,#usercentrics-root,#didomi-host,#truste-consent-track,#qc-cmp2-container,
.fc-consent-root,.cc-window,.cookie-banner,.cookie-notice,.cookie-consent,#cookie-banner,#cookie-notice,#cookieConsent,#gdpr-banner,.gdpr-banner,
[id^="sp_message_container"],[aria-label*="cookie" i][role="dialog"],[class*="CookieBanner"],[class*="cookie-consent"],[class*="consent-banner"]{display:none!important}
html,body{overflow:visible!important}::-webkit-scrollbar{display:none!important}`;
let shotChain = Promise.resolve(), shotSession = null;
function shotSes() {
  if (shotSession) return shotSession;
  const ses = session.fromPartition('capsa-shot'); // no "persist:" prefix: lives in memory only
  ses.webRequest.onBeforeRequest((d, cb) => {
    try { const u = new URL(d.url); if (/^(data|blob):$/.test(u.protocol)) return cb({}); if (!/^https?:$/.test(u.protocol) || privateHost(u.hostname)) return cb({ cancel: true }); } catch { return cb({ cancel: true }); }
    cb({});
  });
  ses.setPermissionRequestHandler((_wc, _p, cb) => cb(false));
  ses.setPermissionCheckHandler(() => false);
  ses.on('will-download', (e) => e.preventDefault());
  return (shotSession = ses);
}
async function screenshot(url) {
  if (!httpUrl(url) || !(await checkUrl(url)).ok) return { ok: false, error: 'This address cannot be captured.' };
  const ses = shotSes();
  const win = new BrowserWindow({ show: false, width: 1280, height: 800, webPreferences: { session: ses, sandbox: true, contextIsolation: true, nodeIntegration: false,
    webSecurity: true, disableDialogs: true, backgroundThrottling: false, spellcheck: false, autoplayPolicy: 'document-user-activation-required' } });
  const wc = win.webContents; wc.setAudioMuted(true);
  wc.setWindowOpenHandler(() => ({ action: 'deny' }));
  wc.on('will-navigate', (ev, to) => { try { if (privateHost(new URL(to).hostname)) ev.preventDefault(); } catch { ev.preventDefault(); } });
  try {
    await Promise.race([wc.loadURL(url, { userAgent: wc.getUserAgent().replace(/Electron\/\S+\s?|Capsa\/\S+\s?/g, '') }).catch(() => {}), new Promise((r) => setTimeout(r, 20000))]);
    if (wc.isDestroyed()) return { ok: false, error: 'closed' };
    await wc.insertCSS(SHOT_CSS).catch(() => {});
    await new Promise((r) => setTimeout(r, 1500)); // late-loading pictures and fonts
    const title = String(wc.getTitle() || '').trim().slice(0, 300);
    if (/just a moment|attention required|access denied|are you a robot|captcha|verify you are human|security check|request blocked|403 forbidden|not found/i.test(title)) return { ok: false, error: 'The page showed nothing but a check.' };
    const img = await wc.capturePage();
    if (img.isEmpty()) return { ok: false, error: 'The page showed nothing.' };
    const small = img.resize({ width: 1024 }), { width, height } = small.getSize();
    const jpg = small.toJPEG(80);
    if (jpg.length < 6000) return { ok: false, error: 'The page was blank.' }; // a white or empty page is not worth a picture
    return { ok: true, image: media.put(jpg, 'jpg'), w: width, h: height, title: /^https?:/.test(title) ? '' : title };
  } catch (e) { return { ok: false, error: String(e.message || e) }; }
  finally { if (!win.isDestroyed()) win.destroy(); ses.clearStorageData().catch(() => {}); ses.clearCache().catch(() => {}); }
}
ipcMain.handle('web:shot', (_e, url) => { const run = shotChain.then(() => screenshot(String(url || ''))); shotChain = run.catch(() => {}); return run; });

// A PDF from the web, kept as a local file. Null when it is not reachable or not really a PDF.
async function fetchPdf(url) {
  try {
    if (!httpUrl(url) || !(await checkUrl(url)).ok) return null;
    const r = await net.fetch(url, { headers: UA, signal: AbortSignal.timeout(60000) });
    if (!r.ok || (r.url && r.url !== url && !(await checkUrl(r.url)).ok)) return null;
    const buf = await readCapped(r, 120e6);
    return buf && buf.subarray(0, 1024).includes('%PDF-') ? { file: media.put(buf, 'pdf'), size: buf.length } : null;
  } catch { return null; }
}
// Public numbers for a code repository, from the host's free public API (no key, no account). Missing numbers are left out.
async function repoStats({ host, owner, name }) {
  const api = host === 'github.com' ? `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`
    : host === 'codeberg.org' ? `https://codeberg.org/api/v1/repos/${encodeURIComponent(owner)}/${encodeURIComponent(name)}`
    : `https://gitlab.com/api/v4/projects/${encodeURIComponent(owner + '/' + name)}`;
  try {
    const r = await net.fetch(api, { headers: { ...UA, accept: 'application/json' }, signal: AbortSignal.timeout(10000) });
    if (!r.ok) return {};
    const j = JSON.parse((await readCapped(r, 2e6)).toString('utf8'));
    const num = (v) => (Number.isFinite(v) ? v : null), str = (v, n = 200) => (typeof v === 'string' ? v.slice(0, n) : '');
    const out = { stars: num(j.stargazers_count ?? j.stars_count ?? j.star_count), forks: num(j.forks_count ?? j.forks), language: str(j.language, 40),
      license: str(j.license && (j.license.spdx_id || j.license.name), 40), about: str(j.description, 500), updatedAt: str(j.pushed_at || j.updated_at || j.last_activity_at, 30), archived: j.archived === true || undefined };
    for (const k of Object.keys(out)) if (out[k] == null || out[k] === '') delete out[k];
    return out;
  } catch { return {}; }
}

// Is a saved page still there? Reads only the status line, never the page. "gone" means the site itself said 404 or 410 (asked twice,
// the second time with GET in case it mishandles HEAD). Anything that could be a temporary block (401, 403, 429, 5xx, timeouts)
// is "unknown" and never marks a link as gone. A failed connection is "unreachable": it only counts when other links still work.
ipcMain.handle('web:check', async (_e, url) => {
  try {
    if (!httpUrl(url)) return { state: 'unknown' };
    if (!(await checkUrl(url)).ok) return { state: 'unknown' }; // an address on this computer or network is never contacted
    const ask = async (method) => {
      const res = await net.fetch(url, { method, headers: UA, redirect: 'follow', signal: AbortSignal.timeout(15000) });
      try { res.body && res.body.cancel && await res.body.cancel(); } catch { /* nothing to cancel */ }
      if (res.url && res.url !== url && !(await checkUrl(res.url)).ok) return 0; // redirected to a local address: treat as unknown
      return res.status;
    };
    let status = await ask('HEAD');
    if (status >= 400 || status === 0) status = await ask('GET');
    if (status >= 200 && status < 400) return { state: 'ok', status };
    if (status === 404 || status === 410) return { state: 'gone', status };
    return { state: 'unknown', status };
  } catch (e) {
    const m = String((e && (e.message || e.code)) || '');
    return /ERR_NAME_NOT_RESOLVED|ERR_CONNECTION|ERR_INTERNET|ERR_NETWORK|ERR_ADDRESS|ENOTFOUND|ECONN|EAI_AGAIN|fetch failed/i.test(m) ? { state: 'unreachable' } : { state: 'unknown' };
  }
});

// Fetch a URL, extract metadata + a clutter-free reader text (the "smart bookmark" pipeline).
ipcMain.handle('web:fetch', async (_e, url) => {
  try {
    if (!httpUrl(url)) return { ok: false, error: 'Only web links (http or https) can be saved.' };
    const where = new URL(url), plain = { ok: true, title: where.hostname, image: '', description: '', site: where.hostname.replace(/^www\./, ''), type: '', article: '', product: false, fileKind: '', pdfFile: '', pdfSize: 0, video: null };
    if (!(await checkUrl(url)).ok) return plain; // an address on this computer or its network is saved as a plain link and never fetched
    const res = await net.fetch(url, { headers: UA, signal: AbortSignal.timeout(FETCH_MS) });
    if (!httpUrl(res.url || url)) return { ok: false, error: 'The link redirected somewhere that is not a web page.' };
    if (res.url && res.url !== url && !(await checkUrl(res.url)).ok) return plain; // redirected to a local address: the answer is thrown away unread
    if (!res.ok) return { ok: false, error: `HTTP ${res.status}` }; // never save an error page's text as if it were the link
    const ctype = (res.headers.get('content-type') || '').toLowerCase();
    if (ctype && !/html|xml/.test(ctype)) { // PDFs, images and other files: use a clean title instead of reading binary as text
      const host = new URL(url).hostname.replace(/^www\./, '');
      let name = ''; try { name = decodeURIComponent(new URL(url).pathname.split('/').filter(Boolean).pop() || ''); } catch { /* keep host */ }
      const fileKind = ctype.startsWith('image/') ? 'image' : /pdf/.test(ctype) ? 'pdf' : ctype.startsWith('audio/') ? 'audio' : ctype.startsWith('video/') ? 'video' : '';
      let pdfFile = '', pdfSize = 0; // a linked PDF is kept as a real file, so it can never disappear from the web
      if (fileKind === 'pdf') {
        const buf = await readCapped(res, 120e6); // never reads more than the limit, even if the server hides the real size
        if (buf && buf.subarray(0, 1024).includes('%PDF-')) { pdfFile = media.put(buf, 'pdf'); pdfSize = buf.length; }
      }
      return { ok: true, title: name || host, image: fileKind === 'image' ? await cacheImage(url) : '', description: '', site: host, type: '', article: '', product: false,
        fileKind, pdfFile, pdfSize, video: fileKind === 'video' ? { provider: 'Video file', id: name, duration: null } : null };
    }
    const html = decodeHtml(await readCapped(res, 2_000_000, true), ctype);
    const title = meta(html, 'og:title', 'twitter:title') || titleOf(html);
    let image = meta(html, 'og:image', 'twitter:image');
    if (image) { try { image = new URL(image, url).href; } catch {} }
    if (image) image = await cacheImage(image);
    const description = meta(html, 'og:description', 'description', 'twitter:description');
    const type = meta(html, 'og:type');
    const site = meta(html, 'og:site_name') || new URL(url).hostname.replace(/^www\./, '');
    const articleText = readerText(html); // one linear pass, capped, so a broken page can never freeze the app
    const price = /product/i.test(type) || html.includes('"price"') || html.includes('product:price');
    // Detectors: video (provider, length, channel), price, author, reading time, recipe/book hints
    const ld = parseLd(html), article = articleText, video = parseVideo(html, url, ld);
    if (video && !image && video.thumb) image = await cacheImage(video.thumb);
    if (video && !image && video.provider === 'YouTube' && video.id) image = await cacheImage(`https://i.ytimg.com/vi/${video.id}/hqdefault.jpg`);
    const entity = parseEntity(html, res.url || url, ld);
    let pdfFile = '', pdfSize = 0;
    if (entity && entity['@type'] === 'Paper') { // an arXiv paper: keep the paper itself, so it survives link rot and can be read and searched
      const r = await fetchPdf(`https://arxiv.org/pdf/${entity.arxiv}`); if (r) { pdfFile = r.file; pdfSize = r.size; }
    }
    if (entity && entity['@type'] === 'Repository') Object.assign(entity, await repoStats(entity)); // stars, language, licence
    return { ok: true, title, image, description, site, type, article, product: !!price || !!ld.product, video, price: parsePrice(html, ld),
      recipe: !!ld.recipe, book: !!ld.book, ...parseAuthorDate(html, ld), readMin: readingMinutes(article), entity, pdfFile, pdfSize };
  } catch (e) {
    return { ok: false, error: String(e.message || e) };
  }
});

/* ---------- settings (sync folder, encrypted AI key, browser choice) ---------- */
const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');
const readSettings = () => { try { return JSON.parse(fs.readFileSync(settingsFile(), 'utf8')); } catch { return {}; } };
const writeSettings = (s) => { const f = settingsFile(), tmp = f + '.tmp'; fs.writeFileSync(tmp, JSON.stringify(s)); fs.renameSync(tmp, f); }; // a crash mid-write must not wipe the sync folder and AI key
const syncPath = () => { // a sync file made under the old name keeps being used, so devices on older versions stay in step
  const d = readSettings().syncDir; if (!d) return d;
  const old = path.join(d, 'mindspace-sync.json'), fresh = path.join(d, 'capsa-sync.json');
  return fs.existsSync(old) && !fs.existsSync(fresh) ? old : fresh;
};

ipcMain.handle('settings:get', () => {
  const s = readSettings();
  const b = browserChoice();
  return { syncDir: s.syncDir || '', hasKey: !!s.aiKey, dbPath: dbFile(), browser: { mode: b.mode, exe: b.exe, custom: s.browserPath || '' } };
});
ipcMain.handle('settings:setKey', (_e, key) => {
  const s = readSettings();
  if (!key) delete s.aiKey;
  else {
    if (!safeStorage.isEncryptionAvailable()) return { ok: false, error: 'Secure key storage is unavailable on this system.' };
    const backend = typeof safeStorage.getSelectedStorageBackend === 'function' ? safeStorage.getSelectedStorageBackend() : '';
    if (process.platform === 'linux' && (backend === 'basic_text' || backend === 'unknown')) return { ok: false, error: 'No system keyring (GNOME Keyring or KWallet) was found, so the key could not be stored safely. Install one and restart Capsa.' };
    s.aiKey = safeStorage.encryptString(key.trim()).toString('base64');
  }
  writeSettings(s);
  return { ok: true };
});
ipcMain.handle('browser:set', (_e, mode) => {
  if (!['auto', 'system'].includes(mode)) return false;
  const s = readSettings(); s.browser = mode; writeSettings(s); return true;
});
ipcMain.handle('browser:choose', async () => {
  const r = await dialog.showOpenDialog({ title: 'Choose the browser to open links with', properties: ['openFile'], ...(IS_WIN ? { filters: [{ name: 'Programs', extensions: ['exe'] }] } : IS_MAC ? { defaultPath: '/Applications', filters: [{ name: 'Applications', extensions: ['app'] }] } : { defaultPath: '/usr/bin' }) });
  if (r.canceled || !validExe(r.filePaths[0])) return false;
  const s = readSettings(); s.browser = 'custom'; s.browserPath = r.filePaths[0]; writeSettings(s); return true;
});
ipcMain.handle('sync:choose', async () => {
  const r = await dialog.showOpenDialog({ title: 'Choose a sync folder (e.g. in OneDrive or Dropbox)', properties: ['openDirectory', 'createDirectory'] });
  if (r.canceled) return '';
  const s = readSettings(); s.syncDir = r.filePaths[0]; writeSettings(s);
  return s.syncDir;
});
ipcMain.handle('sync:stop', () => { const s = readSettings(); delete s.syncDir; writeSettings(s); return true; });
let syncSeen = ''; // size and time of the shared file as last read or written by this computer
const fileSig = (f) => { try { const st = fs.statSync(f); return `${st.size}:${st.mtimeMs}`; } catch { return ''; } };
ipcMain.handle('sync:pull', () => {
  const f = syncPath(), sig = f ? fileSig(f) : '';
  if (!sig || sig === syncSeen) return null; // nothing new in the folder: do not read and check a whole library again for nothing
  try { media.mirrorFrom(path.join(readSettings().syncDir, 'media')); } catch { /* sync folder offline */ }
  syncSeen = sig; // remembered even if reading fails, so a bad file is not re-read every few seconds; its next change is read again
  try { return cleanData(readJsonFile(f)); } catch (e) { log('sync read failed:', e); return null; }
});
ipcMain.handle('sync:push', (_e, data) => {
  const p = syncPath(); if (!p) return false;
  media.mirrorTo(path.join(readSettings().syncDir, 'media')); // pictures first, so other devices never see a dangling reference
  fs.writeFileSync(p + '.tmp', JSON.stringify(data)); fs.renameSync(p + '.tmp', p); syncSeen = fileSig(p); return true;
});
ipcMain.handle('backup:export', async (_e, data) => {
  const r = await dialog.showSaveDialog({ defaultPath: 'capsa-backup.json', filters: [{ name: 'JSON', extensions: ['json'] }] });
  if (r.canceled) return false;
  // The list goes in the .json file; every picture and PDF it uses is copied into a folder beside it (named like the file, ending "-files").
  // Putting pictures inside the .json made it huge, failed for big libraries, and left PDFs out altogether.
  const json = JSON.stringify(data), used = new Set(); for (const m of json.matchAll(/mind-media:\/\/f\/([\w.-]+)/g)) used.add(m[1]);
  const dir = r.filePath.replace(/\.json$/i, '') + '-files'; let files = 0;
  if (used.size) { fs.mkdirSync(dir, { recursive: true }); for (const n of used) { const src = media.path(n); try { if (src && fs.existsSync(src)) { const t = path.join(dir, n); if (!fs.existsSync(t)) fs.copyFileSync(src, t); files++; } } catch { /* a missing picture must not stop the backup */ } } }
  fs.writeFileSync(r.filePath + '.tmp', json); fs.renameSync(r.filePath + '.tmp', r.filePath);
  return { ok: true, files, folder: used.size ? path.basename(dir) : '' };
});
// Pictures and PDFs that no item refers to any more (and are at least a week old). Counting is free; removing needs the user's yes.
ipcMain.handle('media:cleanup', async (_e, mode) => {
  const list = media.unused(store.referencedMedia(), 7), bytes = list.reduce((a, f) => a + f.size, 0);
  if (mode !== 'remove') return { files: list.length, bytes };
  const r = await dialog.showMessageBox(mainWin() || undefined, { type: 'warning', buttons: ['Remove', 'Cancel'], defaultId: 1, cancelId: 1,
    message: `Remove ${list.length} unused file${list.length === 1 ? '' : 's'}?`, detail: 'These pictures and PDFs are not used by any item, including items in the Trash. This cannot be undone.' });
  return r.response === 0 ? media.remove(list) : { files: 0, bytes: 0, cancelled: true };
});
ipcMain.handle('media:put', (_e, dataUrl) => media.putDataUrl(dataUrl));
// Text recognition runs here, in the background, on a file Capsa itself stored. Nothing leaves the computer.
ipcMain.handle('ocr:run', async (_e, url) => {
  const file = media.path(String(url).replace(/^mind-media:\/\/f\//, ''));
  if (!file || !fs.existsSync(file) || /\.svg$/i.test(file) || media.oversize(path.basename(file))) return { ok: false };
  try { return { ok: true, ...(await ocr.recognize(fs.readFileSync(file))) }; } catch (e) { return { ok: false, error: String(e.message || e) }; }
});
/* ---------- PDFs ---------- */
const openDir = () => path.join(app.getPath('userData'), 'open'); // copies handed to the PDF viewer; emptied when Capsa starts and quits
const mediaFile = (url, ext) => { const f = media.path(String(url || '').replace(/^mind-media:\/\/f\//, '')); return f && ext.test(f) && fs.existsSync(f) ? f : null; };
ipcMain.handle('pdf:pick', async () => {
  const r = await dialog.showOpenDialog({ title: 'Choose PDF files', properties: ['openFile', 'multiSelections'], filters: [{ name: 'PDF documents', extensions: ['pdf'] }] });
  return r.canceled ? [] : r.filePaths;
});
ipcMain.handle('pdf:add', async (_e, p) => {
  p = String(p || '');
  if (!/\.pdf$/i.test(p) || isUnc(p) || !path.isAbsolute(p) || !fs.existsSync(p) || !fs.statSync(p).isFile()) return { ok: false, error: 'That is not a PDF file.' };
  const fd = fs.openSync(p, 'r'), head = Buffer.alloc(1024); const n = fs.readSync(fd, head, 0, 1024, 0); fs.closeSync(fd);
  if (!head.subarray(0, n).includes('%PDF-')) return { ok: false, error: 'That file does not look like a real PDF.' };
  try { return { ok: true, ...(await media.putFile(p, 'pdf')), name: path.basename(p), created: fs.statSync(p).mtimeMs }; } catch (e) { return { ok: false, error: `Could not copy it: ${e.message}` }; }
});
/* ---------- music ---------- */
ipcMain.handle('audio:pick', async () => {
  const r = await dialog.showOpenDialog({ title: 'Choose songs', properties: ['openFile', 'multiSelections'], filters: [{ name: 'Music', extensions: AUDIO_EXT }] });
  return r.canceled ? [] : r.filePaths;
});
ipcMain.handle('audio:add', async (_e, p) => {
  p = String(p || '');
  const ext = path.extname(p).slice(1).toLowerCase();
  try {
    if (!AUDIO_EXT.includes(ext) || isUnc(p) || !path.isAbsolute(p) || !fs.statSync(p).isFile()) return { ok: false, error: 'That is not a music file.' };
    const fd = fs.openSync(p, 'r'), head = Buffer.alloc(16); const n = fs.readSync(fd, head, 0, 16, 0); fs.closeSync(fd);
    if (!looksLikeAudio(head.subarray(0, n), ext)) return { ok: false, error: 'That file does not look like real music.' };
    const stored = await media.putFile(p, ext); // a copy is kept in your library, so the song still plays if the original moves
    const { picture, ...info } = readAudioInfo(p);
    let cover = ''; if (picture) { try { cover = media.put(picture.data, picture.mime === 'image/png' ? 'png' : 'jpg'); } catch { /* a cover too large to open is left out */ } }
    return { ok: true, ...stored, ...info, cover, ext, name: path.basename(p), created: Date.now() };
  } catch (e) { return { ok: false, error: `Could not add it: ${e.message}` }; }
});
// The title, channel and picture of a YouTube video, from YouTube's public "oEmbed" answer. Only an id is accepted, never a link.
// The songs behind a Spotify or Apple Music link. Only links of those two shapes are fetched.
ipcMain.handle('music:link', async (_e, url) => {
  const link = musicLink(url); if (!link) return { name: '', tracks: [] };
  try {
    const apple = link.service === 'apple';
    const res = await net.fetch(apple ? `https://itunes.apple.com/lookup?id=${link.id}&country=${link.country}${link.kind === 'album' ? '&entity=song&limit=100' : ''}`
      : `https://open.spotify.com/embed/${link.kind}/${link.id}`, { headers: UA, signal: AbortSignal.timeout(FETCH_MS) });
    if (!res.ok) return { name: '', tracks: [] };
    const body = (await readCapped(res, 3_000_000, true)).toString('utf8');
    const found = apple ? appleTracks(JSON.parse(body)) : spotifyTracks(body, link);
    const covers = new Map(); // the songs of an album share one picture
    for (const t of found.tracks) {
      if (t.cover && !covers.has(t.cover)) { const got = await cacheImage(t.cover); covers.set(t.cover, got.startsWith('mind-media:') ? got : ''); }
      t.cover = covers.get(t.cover) || '';
    }
    return found;
  } catch { return { name: '', tracks: [] }; } // offline, or the service changed its page
});
ipcMain.handle('youtube:playlist', async (_e, id) => {
  id = String(id || ''); if (!/^[\w-]{10,60}$/.test(id)) return { title: '', ids: [] };
  try {
    const res = await net.fetch(`https://www.youtube.com/playlist?list=${id}`, { headers: UA, signal: AbortSignal.timeout(FETCH_MS) });
    if (res.ok) return youtubePlaylist((await readCapped(res, 3_000_000, true)).toString('utf8'));
  } catch { /* offline */ }
  return { title: '', ids: [] };
});
ipcMain.handle('youtube:info', async (_e, id, quick) => {
  id = String(id || ''); if (!/^[\w-]{11}$/.test(id)) return {};
  const out = { title: '', author: '', image: '', music: false, checked: false };
  if (!quick) try { // YouTube files every video under a category, and says it on the video's own page
    const res = await net.fetch(`https://www.youtube.com/watch?v=${id}`, { headers: UA, signal: AbortSignal.timeout(FETCH_MS) });
    if (res.ok) { const c = youtubeCategory((await readCapped(res, 2_000_000, true)).toString('utf8')); out.checked = !!c; out.music = c === 'Music'; }
  } catch { /* offline: asked again another time */ }
  try {
    const res = await net.fetch(`https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(`https://www.youtube.com/watch?v=${id}`)}`, { headers: UA, signal: AbortSignal.timeout(FETCH_MS) });
    if (res.ok) { const j = JSON.parse((await readCapped(res, 100_000)).toString('utf8')); out.title = String(j.title || '').slice(0, 300); out.author = String(j.author_name || '').slice(0, 300); }
  } catch { /* offline: the song is saved without its name, and still plays later */ }
  for (const size of ['maxresdefault', 'mqdefault']) { const got = await cacheImage(`https://i.ytimg.com/vi/${id}/${size}.jpg`); if (got.startsWith('mind-media:')) { out.image = got; break; } } // not every video has the large one
  return out;
});
// Open in the computer's own PDF app, under its real name (our stored copy is named by content).
ipcMain.handle('pdf:open', async (_e, { url, name }) => {
  const f = mediaFile(url, /\.pdf$/i); if (!f) return 'The PDF file was not found.';
  const dir = path.join(openDir(), crypto.createHash('sha1').update(f).digest('hex').slice(0, 12)); fs.mkdirSync(dir, { recursive: true, mode: 0o700 }); // our own folder, not the shared temp folder
  const safe = (String(name || 'document.pdf').replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').replace(/(\.pdf)?$/i, '.pdf')).slice(0, 120);
  const copy = path.join(dir, safe); try { fs.copyFileSync(f, copy); return shell.openPath(copy); } catch { return shell.openPath(f); }
});
ipcMain.handle('pdf:reveal', (_e, url) => { const f = mediaFile(url, /\.pdf$/i); if (f) shell.showItemInFolder(f); return !!f; });
ipcMain.handle('pdf:saveAs', async (_e, { url, name }) => {
  const f = mediaFile(url, /\.pdf$/i); if (!f) return false;
  const r = await dialog.showSaveDialog({ defaultPath: String(name || 'document.pdf'), filters: [{ name: 'PDF', extensions: ['pdf'] }] });
  if (r.canceled) return false; fs.copyFileSync(f, r.filePath); return true;
});
ipcMain.handle('pdf:saveBytes', async (_e, { bytes, name } = {}) => { // a copy of a PDF with your marks, made by the reader; your stored copy is never changed
  if (!(bytes instanceof Uint8Array) || bytes.length < 8 || bytes.length > 1024 * 1024 * 1024) return false;
  if (Buffer.from(bytes.subarray(0, 5)).toString('latin1') !== '%PDF-') return false; // only ever a PDF
  const safe = String(name || 'document.pdf').replace(/[\\/:*?"<>|\x00-\x1f]/g, ' ').slice(0, 150).trim() || 'document.pdf';
  const r = await dialog.showSaveDialog({ defaultPath: /\.pdf$/i.test(safe) ? safe : `${safe}.pdf`, filters: [{ name: 'PDF', extensions: ['pdf'] }] });
  if (r.canceled || !r.filePath) return false;
  fs.writeFileSync(r.filePath, Buffer.from(bytes)); return true;
});
ipcMain.handle('ocr:data', async (_e, dataUrl) => { // recognise text in a page image the window rendered (for scanned PDFs)
  const m = /^data:image\/(png|jpeg);base64,(.+)$/.exec(String(dataUrl || '')); if (!m) return { ok: false };
  try { return { ok: true, ...(await ocr.recognize(Buffer.from(m[2], 'base64'))) }; } catch (e) { return { ok: false, error: String(e.message || e) }; }
});
ipcMain.handle('detect:urls', (_e, urls) => (Array.isArray(urls) ? urls : []).map((u) => videoFromUrl(String(u))));
ipcMain.handle('video:pick', async () => {
  const r = await dialog.showOpenDialog({ title: 'Choose video files', properties: ['openFile', 'multiSelections'], filters: [{ name: 'Videos', extensions: ['mp4', 'webm', 'mov', 'm4v', 'mkv', 'avi'] }] });
  return r.canceled ? [] : r.filePaths;
});
ipcMain.handle('file:url', (_e, p) => {
  p = String(p);
  if (!isLocalVideo(p)) throw new Error('not a video file');
  const id = crypto.createHash('sha1').update(p).digest('hex').slice(0, 20) + path.extname(p).toLowerCase();
  localVideos.set(id, p);
  return `mind-local://v/${id}`;
});
// Opening is limited to real video files that exist, so this can never be used to launch a program.
ipcMain.handle('path:open', async (_e, p) => {
  p = String(p);
  if (!isLocalVideo(p)) return 'Video file not found. It may have been moved.';
  return shell.openPath(p);
});
ipcMain.handle('stats:get', () => store.stats());
ipcMain.handle('import:pick', async (_e, mode) => {
  const folder = mode === 'folder';
  const r = await dialog.showOpenDialog({
    title: folder ? 'Choose a folder of notes, images and bookmarks' : 'Choose bookmarks, notes or images to import',
    properties: folder ? ['openDirectory'] : ['openFile', 'multiSelections'],
    filters: folder ? undefined : [{ name: 'Bookmarks, notes, images, PDFs and exports (CSV, JSON)', extensions: ['html', 'htm', 'csv', 'json', 'md', 'markdown', 'txt', 'pdf', 'png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'avif', 'bmp'] }],
  });
  if (r.canceled) return null;
  const res = scan(r.filePaths, media), pdfs = [];
  for (const f of res.pdfs || []) { try { pdfs.push({ ...(await media.putFile(f.path, 'pdf')), name: f.name, created: f.created }); } catch { /* unreadable PDF: skip it */ } }
  return { ...res, pdfs };
});
ipcMain.handle('export:html', async (_e, { html, name }) => {
  const r = await dialog.showSaveDialog({ defaultPath: `${name}.html`, filters: [{ name: 'Web page', extensions: ['html'] }] });
  if (r.canceled) return false;
  // Standalone pages must carry their own pictures, so inline the local image files.
  fs.writeFileSync(r.filePath, html.replace(/mind-media:\/\/f\/[\w.-]+/g, (u) => media.toDataUrl(u))); shell.showItemInFolder(r.filePath); return true;
});
ipcMain.handle('backup:import', async () => {
  const r = await dialog.showOpenDialog({ filters: [{ name: 'JSON', extensions: ['json'] }], properties: ['openFile'] });
  if (r.canceled) return null;
  try {
    const data = cleanData(readJsonFile(r.filePaths[0]));
    try { media.mirrorFrom(r.filePaths[0].replace(/\.json$/i, '') + '-files'); } catch (e) { log('backup pictures could not be copied in:', e); } // the pictures and PDFs saved beside the backup
    return data;
  } catch (e) { log('backup import failed:', e); return null; }
});

// Optional AI enrichment, only active when the user supplies their own Anthropic key.
// Summaries and tags: off, local Ollama, or Claude with the user's own key (see ai.js). Ollama is only ever reached on this computer.
const aiEnv = () => { const s = readSettings(); return { fetch: net.fetch.bind(net), provider: s.aiProvider || 'auto', hasKey: !!s.aiKey, ollamaModel: s.ollamaModel || '',
  key: () => (s.aiKey ? safeStorage.decryptString(Buffer.from(s.aiKey, 'base64')) : '') }; };
ipcMain.handle('ai:enrich', async (_e, { title, text } = {}) => ai.enrich(aiEnv(), { title: String(title || '').slice(0, 500), text: String(text || '') }));
ipcMain.handle('ai:status', () => ai.status(aiEnv()));
ipcMain.handle('ai:describeImage', (_e, { image } = {}) => ai.describeImage(aiEnv(), { image }));
ipcMain.handle('ai:setProvider', (_e, { provider, model } = {}) => {
  if (!['auto', 'off', 'ollama', 'anthropic'].includes(provider)) return false;
  const s = readSettings(); s.aiProvider = provider; if (typeof model === 'string') s.ollamaModel = model.slice(0, 100); writeSettings(s); return true;
});

/* ---------- quick-save hotkey ---------- */
const mainWin = () => BrowserWindow.getAllWindows()[0];
function startServices() {
  if (!globalShortcut.register('CommandOrControl+Shift+M', () => {
    const w = mainWin(); if (!w) return;
    const img = clipboard.readImage(); const text = clipboard.readText();
    if (w.isMinimized()) w.restore(); w.show(); w.focus();
    if (!img.isEmpty()) w.webContents.send('quick-save', { image: img.toDataURL() });
    else if (text.trim()) w.webContents.send('quick-save', { text: text.trim() });
  })) log('the quick-save shortcut (Ctrl/Cmd+Shift+M) is already used by another program');
}

// One Capsa at a time: a second launch just brings the first window forward
// (two instances would fight over the database).
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) app.quit();
app.on('second-instance', () => { const w = mainWin(); if (w) { if (w.isMinimized()) w.restore(); w.focus(); } });

if (gotLock) app.whenReady().then(() => { // a second copy must not open the database or create a window while it quits
  const ses = session.defaultSession; // the app asks for nothing except reminders, copy buttons and full-screen video
  ses.setPermissionRequestHandler((wc, perm, cb, details) => cb(ALLOWED_PERMISSIONS.has(perm) && fromApp(details.requestingUrl || wc.getURL())));
  ses.setPermissionCheckHandler((wc, perm, _origin, details) => ALLOWED_PERMISSIONS.has(perm) && fromApp((details && details.requestingUrl) || (wc && wc.getURL()) || ''));
  ses.setDevicePermissionHandler(() => false);
  // YouTube's player refuses to start (error 153) unless it is told which app embeds it; a window loaded from disk says nothing.
  ses.webRequest.onBeforeSendHeaders({ urls: ['https://www.youtube-nocookie.com/*'] }, (d, cb) => cb({ requestHeaders: { ...d.requestHeaders, Referer: 'https://io.github.foundry-tx.capsa/' } }));
  media = new Media(path.join(dataDir(), 'media'));
  protocol.handle('mind-media', (req) => {
    const file = media.path(decodeURIComponent(new URL(req.url).pathname.replace(/^\//, '')));
    if (!file || !fs.existsSync(file)) return new Response('not found', { status: 404 });
    const SAFE = { 'x-content-type-options': 'nosniff', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; sandbox" }; // even opened directly, a stored file can never run script
    if (/\.pdf$/i.test(file)) { // PDFs can be huge: stream them (with range support) instead of reading them whole
      return net.fetch(pathToFileURL(file).href, { headers: req.headers.get('range') ? { range: req.headers.get('range') } : {} }).then((r) => {
        const h = new Headers(r.headers); h.set('content-type', 'application/pdf'); h.set('access-control-allow-origin', '*'); Object.entries(SAFE).forEach(([k, v]) => h.set(k, v)); return new Response(r.body, { status: r.status, headers: h });
      });
    }
    const sound = AUDIO_MIME[path.extname(file).slice(1).toLowerCase()];
    if (sound) return serveRange(file, req.headers.get('range'), { ...SAFE, 'content-type': sound, 'access-control-allow-origin': '*' }, Readable); // songs are streamed, so the player can jump to any moment
    const big = media.oversize(path.basename(file)); // a picture too large to open safely is never handed to the window, which would be killed trying to draw it
    if (big) return new Response(TOO_BIG_SVG(big), { headers: { ...SAFE, 'content-type': 'image/svg+xml', 'access-control-allow-origin': '*' } });
    return new Response(fs.readFileSync(file), { headers: { ...SAFE, 'content-type': MIME[path.extname(file).slice(1)] || 'application/octet-stream', 'access-control-allow-origin': '*', 'cache-control': 'max-age=31536000' } });
  });
  protocol.handle('mind-pdf', (req) => {
    const rel = path.normalize(decodeURIComponent(new URL(req.url).pathname).replace(/^\/+/, ''));
    const file = path.join(pdfjsDir, rel);
    const type = PDFJS_MIME[path.extname(file).toLowerCase()];
    if (!type || rel.startsWith('..') || !file.startsWith(pdfjsDir + path.sep)) return new Response('forbidden', { status: 403 }); // nothing outside the reader's own folder
    if (!fs.existsSync(file)) return new Response('not found', { status: 404 });
    return new Response(fs.readFileSync(file), { headers: { 'content-type': type, 'access-control-allow-origin': '*', 'cache-control': 'max-age=31536000' } });
  });
  protocol.handle('mind-model', (req) => {
    const name = path.basename(decodeURIComponent(new URL(req.url).pathname));
    if (!/^[\w.-]+\.(json|bin)$/.test(name)) return new Response('forbidden', { status: 403 });
    const file = path.join(modelDir, name);
    if (!fs.existsSync(file)) return new Response('not found', { status: 404 });
    return new Response(fs.readFileSync(file), { headers: { 'content-type': name.endsWith('.json') ? 'application/json' : 'application/octet-stream', 'access-control-allow-origin': '*', 'cache-control': 'max-age=31536000' } });
  });
  protocol.handle('mind-ai', (req) => {
    const file = path.resolve(aiDir, decodeURIComponent(new URL(req.url).pathname).replace(/^\/+/, ''));
    const type = AI_MIME[path.extname(file).toLowerCase()];
    if (!type || !file.startsWith(aiDir + path.sep)) return new Response('forbidden', { status: 403 }); // nothing outside the model folder, and only known file types
    let st; try { st = fs.statSync(file); } catch { return new Response('not found', { status: 404 }); }
    if (!st.isFile()) return new Response('not found', { status: 404 });
    return new Response(Readable.toWeb(fs.createReadStream(file)), { headers: { 'content-type': type, 'content-length': String(st.size), 'access-control-allow-origin': '*', 'cache-control': 'max-age=31536000' } }); // streamed: the biggest model is 85 MB
  });
  protocol.handle('mind-local', async (req) => {
    const file = localVideos.get(new URL(req.url).pathname.replace(/^\//, ''));
    if (!file || !fs.existsSync(file)) return new Response('not found', { status: 404 });
    const headers = {}; const range = req.headers.get('range'); if (range) headers.range = range; // lets the player seek
    const r = await net.fetch(pathToFileURL(file).href, { headers });
    const out = new Headers(r.headers); out.set('access-control-allow-origin', '*');
    return new Response(r.body, { status: r.status, headers: out });
  });
  try { fs.rmSync(openDir(), { recursive: true, force: true }); } catch { /* a viewer may still hold a file */ }
  try { store = new Store(dataDir(), path.join(app.getPath('userData'), 'mind.json'), media); }
  catch (e) { log('library could not be opened:', e); dialog.showErrorBox('Capsa cannot open this library', `${String(e.message || e)}\n\nNothing was changed or deleted. Close any other program that may be using it (a backup or sync tool, or another copy of Capsa) and start Capsa again.`); app.exit(1); return; } // e.g. a library made by a newer version: left untouched
  setInterval(() => store.backup(), 3600e3); // snapshots are limited to one an hour, so this only acts when you have been working
  createWindow(); startServices();
  if (store.recovered) { const { from, damagedCopy, reason } = store.recovered; log('library was', reason || 'damaged', 'and restored from', from); dialog.showMessageBox(mainWin(), { type: 'warning', message: 'Capsa repaired your library', detail: reason === 'empty' || reason === 'missing' ? `The library file was ${reason === 'empty' ? 'empty' : 'missing'}. A sync tool, antivirus or a full disk often causes that. Capsa restored the newest automatic copy (${from}). Changes made after that copy was taken may be missing.\n\nIf you meant to start over, quit Capsa and delete the backups folder next to the library file.` : from ? `The library file was damaged, so Capsa restored the newest automatic copy (${from}). Changes made after that copy was taken may be missing.\n\nThe damaged file was kept at:\n${damagedCopy}` : `The library file was damaged and no automatic copy existed, so Capsa started with an empty library.\n\nThe damaged file was kept at:\n${damagedCopy}` }); }
});
app.on('will-quit', () => { globalShortcut.unregisterAll(); store?.close(); ocr.stop(); try { fs.rmSync(openDir(), { recursive: true, force: true }); } catch { /* still open in a viewer */ } });
app.on('window-all-closed', () => { if (process.platform !== 'darwin') app.quit(); });
app.on('activate', () => { if (store && !BrowserWindow.getAllWindows().length) createWindow(); }); // Mac: clicking the Dock icon reopens the window
