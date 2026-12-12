// Keeps the app from being used to poke at the user's own network. Saving a link makes Capsa fetch the page, and a web page can
// name any address it likes for its picture or video thumbnail, so those requests must never reach this computer, the home
// router, a company intranet or a cloud "metadata" address. Links to such addresses can still be saved; they are just not fetched.
const net = require('net');
const dns = require('dns').promises;

const v4 = (ip) => ip.split('.').map(Number);
function privateV4(ip) {
  const [a, b, c] = v4(ip);
  return a === 0 || a === 10 || a === 127 || a >= 224 // this host, private, loopback, multicast and reserved
    || (a === 100 && b >= 64 && b <= 127) || (a === 169 && b === 254) // shared (carrier) space, link-local (cloud metadata lives at 169.254.169.254)
    || (a === 172 && b >= 16 && b <= 31) || (a === 192 && b === 168) || (a === 192 && b === 0 && c === 0) || (a === 198 && (b === 18 || b === 19));
}
function privateV6(ip) {
  const x = ip.toLowerCase().replace(/^\[|\]$/g, '').split('%')[0];
  const mapped = /^(?:::ffff:|64:ff9b::)(\d+\.\d+\.\d+\.\d+)$/.exec(x);
  if (mapped) return privateV4(mapped[1]);
  const hex = /^(?:::ffff:|64:ff9b::)([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(x); // the same address written in hex
  if (hex) { const n = (parseInt(hex[1], 16) << 16) | parseInt(hex[2], 16); return privateV4([n >>> 24, (n >>> 16) & 255, (n >>> 8) & 255, n & 255].join('.')); }
  return x === '::' || x === '::1' || /^f[cd]/.test(x) || /^fe[89ab]/.test(x) || /^ff/.test(x);
}
// Is this host name or address on a private network (by its spelling alone)?
function privateHost(host) {
  const h = String(host || '').toLowerCase().replace(/\.$/, '').replace(/^\[|\]$/g, '');
  if (!h) return true;
  const kind = net.isIP(h);
  if (kind === 4) return privateV4(h);
  if (kind === 6) return privateV6(h);
  return h === 'localhost' || !h.includes('.') || /\.(localhost|local|internal|lan|home|corp|intranet|home\.arpa)$/.test(h); // a one-word name only exists on a local network
}
// Public to fetch? Also looks the name up, so a public-looking name that points at a private address is caught too.
// (A name that changes its answer between this check and the download cannot be caught from here.)
async function checkUrl(url, lookup = dns.lookup) {
  let u; try { u = new URL(String(url)); } catch { return { ok: false, reason: 'not a web address' }; }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') return { ok: false, reason: 'not a web link' };
  if (privateHost(u.hostname)) return { ok: false, reason: 'local network address' };
  if (!net.isIP(u.hostname.replace(/^\[|\]$/g, ''))) {
    try { const all = await lookup(u.hostname, { all: true }); if (all.some((a) => privateHost(a.address))) return { ok: false, reason: 'name points to a local network address' }; } catch { /* unknown name: the download will fail by itself */ }
  }
  return { ok: true };
}
module.exports = { privateHost, checkUrl };
