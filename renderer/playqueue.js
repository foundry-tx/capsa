/* Which song comes next: the order of the songs being played, with shuffle and repeat. No window needed, so it can be tested. */
'use strict';

const REPEATS = ['off', 'all', 'one'];

// The same songs in a random order, keeping `first` at the front (the song that is playing is never interrupted).
function shuffled(ids, first, random = Math.random) {
  const rest = ids.filter((id) => id !== first);
  for (let i = rest.length - 1; i > 0; i--) { const j = Math.floor(random() * (i + 1)); [rest[i], rest[j]] = [rest[j], rest[i]]; }
  return ids.includes(first) ? [first, ...rest] : rest;
}
// The song after (by = 1) or before (by = -1) this one. The buttons always wrap around; a song that simply ended
// follows the repeat setting. null means stop here.
function nextSong(order, current, by, repeat, ended = false) {
  if (!order.length) return null;
  if (ended && repeat === 'one' && order.includes(current)) return current;
  const i = order.indexOf(current), to = i < 0 ? 0 : i + by;
  if (ended && repeat === 'off' && to >= order.length) return null;
  return order[(to + order.length) % order.length];
}
if (typeof module !== 'undefined') module.exports = { REPEATS, shuffled, nextSong };
