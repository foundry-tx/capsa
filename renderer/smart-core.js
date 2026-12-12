/* The small, pure parts of smart search: compact vectors, spelling help and picking the good matches.
   No window or worker is needed here, so the same file is loaded by the app and tested in Node. */
(function (root) {
  // A picture or sentence becomes 512 (or 384) numbers; we keep them as bytes (-127..127), which is 1/4 of the space and plenty exact.
  const toB64 = (a) => { let s = ''; for (let i = 0; i < a.length; i++) s += String.fromCharCode(a[i] & 255); return btoa(s); };
  const fromB64 = (s) => { const b = atob(s), a = new Int8Array(b.length); for (let i = 0; i < b.length; i++) a[i] = (b.charCodeAt(i) << 24) >> 24; return a; };
  const cosine = (a, b) => { let s = 0; const n = Math.min(a.length, b.length); for (let i = 0; i < n; i++) s += a[i] * b[i]; return s / (127 * 127); }; // both are unit length x 127
  const hash = (str) => { let h = 5381; for (let i = 0; i < str.length; i++) h = ((h << 5) + h + str.charCodeAt(i)) | 0; return h >>> 0; };
  // A stored vector is only trusted when it has the right shape (a damaged or hand-edited file must never crash search).
  const goodVec = (s, bytes) => typeof s === 'string' && s.length === Math.ceil(bytes / 3) * 4 && /^[A-Za-z0-9+/]+={0,2}$/.test(s);

  // ---- spelling: the CLIP vocabulary doubles as a dictionary of ~30,000 English words, ordered roughly by how common they are.
  function buildSpell(words) {
    const set = new Set(), byLen = [];
    words.forEach((w, rank) => { if (!/^[a-z]{2,}$/.test(w)) return; set.add(w); (byLen[w.length] ||= []).push([w, rank]); });
    return { set, byLen };
  }
  // Edit distance where swapping two neighbouring letters ("dgo" for "dog") is cheap (0.5) and every other slip costs 1.
  function cost(a, b, max) {
    const n = a.length, m = b.length; if (Math.abs(n - m) > max) return Infinity;
    let p2 = null, p1 = Array.from({ length: m + 1 }, (_, j) => j);
    for (let i = 1; i <= n; i++) {
      const cur = [i]; let rowMin = i;
      for (let j = 1; j <= m; j++) {
        let v = Math.min(p1[j] + 1, cur[j - 1] + 1, p1[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
        if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, p2[j - 2] + 0.5);
        cur[j] = v; if (v < rowMin) rowMin = v;
      }
      if (rowMin > max) return Infinity;
      p2 = p1; p1 = cur;
    }
    return p1[m] <= max ? p1[m] : Infinity;
  }
  function suggest(spell, word, n = 2) {
    const L = word.length, max = L <= 3 ? 1 : L <= 7 ? 1.5 : 2, out = [];
    for (let l = Math.max(2, L - 2); l <= L + 2; l++) for (const [w, rank] of spell.byLen[l] || []) { const c = cost(word, w, max); if (c <= max) out.push([c, rank, w]); }
    out.sort((x, y) => x[0] - y[0] || x[1] - y[1]);
    return out.slice(0, n).map((x) => x[2]);
  }
  // The query with its likely typos fixed: up to two versions (best guess, second guess). [] when nothing looks misspelled.
  function fixQuery(q, spell) {
    const toks = String(q).trim().split(/\s+/).filter(Boolean); if (!toks.length || toks.length > 12) return [];
    const opts = toks.map((t) => { const w = t.toLowerCase(); return /^[a-z]{3,}$/.test(w) && !spell.set.has(w) ? suggest(spell, w, 2) : []; });
    if (!opts.some((o) => o.length)) return [];
    const make = (k) => toks.map((t, i) => opts[i][Math.min(k, opts[i].length - 1)] || t).join(' ');
    const a = make(0), b = make(1);
    return [...new Set([a, b])].filter((v) => v.toLowerCase() !== String(q).trim().toLowerCase());
  }

  // Which scored items count as a match? Only clearly good scores (floor), and only those close to the best one (margin).
  // A search for something you never saved therefore finds nothing, instead of the "least bad" picture.
  function pick(scored, { floor, margin, z = 0, max = 60 }) {
    let best = -1, sum = 0; for (const [, s] of scored) { if (s > best) best = s; sum += s; }
    if (best < floor) return new Map();
    if (z && scored.length >= 15) { // the best match must also stand out from the rest of the library, not just clear a fixed bar
      const mean = sum / scored.length; let v = 0; for (const [, s] of scored) v += (s - mean) ** 2;
      const sd = Math.sqrt(v / scored.length) || 1e-9;
      if ((best - mean) / sd < z) return new Map();
    }
    const keep = scored.filter(([, s]) => s >= Math.max(floor, best - margin)).sort((a, b) => b[1] - a[1]).slice(0, max);
    return new Map(keep);
  }

  const api = { toB64, fromB64, cosine, hash, goodVec, buildSpell, cost, suggest, fixQuery, pick };
  if (typeof module !== 'undefined' && module.exports) module.exports = api; else root.SmartCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
