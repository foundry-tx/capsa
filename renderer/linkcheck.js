/* =====================================================================
   Gone pages. Looks again at saved links that have not been checked for a month and marks the ones whose site now answers 404 or 410.
   The saved reading copy (it.article) stays, so a page that disappears from the web is still readable here.
   Politeness: three at a time, one request per site every 1.5 seconds, only links not checked in the last 30 days.
   ===================================================================== */
const CHECK_EVERY = 30 * 864e5;
const CHECK_HOST_GAP = 1500;
const CHECK_PARALLEL = 3;
const CHECK_MAX_RUN = 400;

// Which links are due, oldest check first. Never a trashed item, a local address or something that is not a web link.
function linkCheckDue(items, now) {
  return items
    .filter((i) => i && i.type === 'link' && !i.trashed && typeof i.url === 'string' && /^https?:\/\//i.test(i.url) && !(i.checked && now - i.checked < CHECK_EVERY))
    .sort((a, b) => (a.checked || 0) - (b.checked || 0))
    .slice(0, CHECK_MAX_RUN);
}

// Records one answer on an item. Returns what changed so the caller can count it. "unreachable" and "unknown" never mark a page as gone.
function linkCheckApply(it, r, now) {
  if (!r || typeof r.state !== 'string') return 'skipped';
  if (r.state === 'gone' && (r.status === 404 || r.status === 410)) { it.gone = { at: now, status: r.status }; it.checked = now; return 'gone'; }
  if (r.state === 'ok') { const was = !!it.gone; delete it.gone; it.checked = now; return was ? 'back' : 'ok'; }
  if (r.state === 'unknown') { it.checked = now; return 'unknown'; } // blocked or temporary: leave any earlier mark as it was, look again next month
  return 'unreachable'; // not stamped as checked, so it is tried again soon
}

let linkChecking = false;
async function checkSavedLinks() {
  if (linkChecking) return toast('Already checking your links');
  const due = linkCheckDue(db.items, Date.now());
  if (!due.length) return toast('Every saved link was checked in the last 30 days');
  linkChecking = true;
  const tally = { ok: 0, gone: 0, back: 0, unknown: 0, unreachable: 0, skipped: 0 };
  const lastHit = new Map(); let next = 0, done = 0, offline = false;
  const total = due.length;
  setStatus(`Checking links… 0 / ${total}`);
  const worker = async () => {
    while (!offline) {
      const it = due[next++]; if (!it) return;
      let host = ''; try { host = new URL(it.url).hostname; } catch { host = it.url; }
      const wait = (lastHit.get(host) || 0) + CHECK_HOST_GAP - Date.now(); lastHit.set(host, Math.max(Date.now(), lastHit.get(host) || 0) + CHECK_HOST_GAP);
      if (wait > 0) await new Promise((r) => setTimeout(r, wait));
      let r; try { r = await window.mind.checkLink(it.url); } catch { r = { state: 'unknown' }; }
      tally[linkCheckApply(it, r, Date.now())]++; done++;
      if (tally.ok + tally.gone + tally.back + tally.unknown === 0 && tally.unreachable >= 6) offline = true; // nothing answered at all: the computer is probably offline
      if (done % 5 === 0) { dirty.add(it.id); setStatus(`Checking links… ${done} / ${total}`); }
      dirty.add(it.id);
    }
  };
  try { await Promise.all(Array.from({ length: CHECK_PARALLEL }, worker)); } finally { linkChecking = false; }
  persist(); setStatus(''); render();
  if (offline) return toast('Capsa could not reach any site. You may be offline, so nothing was marked.');
  toast([tally.gone && `${tally.gone} page${tally.gone === 1 ? ' is' : 's are'} gone (search "gone")`, tally.back && `${tally.back} came back`, !tally.gone && !tally.back && 'No pages are gone', tally.unreachable && `${tally.unreachable} could not be reached`].filter(Boolean).join(', '));
}
