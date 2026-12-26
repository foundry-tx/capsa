const test = require('node:test');
const assert = require('node:assert');
const fs = require('fs');
const path = require('path');
const tmp = require('./helpers/tmp');
const { AUDIO_EXT, looksLikeAudio, readAudioInfo, byteRange, serveRange } = require('../audio');
const { sanitizeData } = require('../sanitize');

const u32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32BE(n); return b; };
const le32 = (n) => { const b = Buffer.alloc(4); b.writeUInt32LE(n); return b; };
const jpg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(200, 7)]);
const save = (name, buf) => { const f = path.join(tmp(), name); fs.writeFileSync(f, buf); return f; };
const syncsafe = (n) => Buffer.from([(n >> 21) & 127, (n >> 14) & 127, (n >> 7) & 127, n & 127]);
const frame = (id, body) => Buffer.concat([Buffer.from(id), u32(body.length), Buffer.alloc(2), body]);
const id3 = (...frames) => { const body = Buffer.concat(frames); return Buffer.concat([Buffer.from('ID3'), Buffer.from([3, 0, 0]), syncsafe(body.length), body]); };

test('an MP3 gives its title, artist, album and cover', () => {
  const f = save('a.mp3', id3(
    frame('TIT2', Buffer.concat([Buffer.from([1, 0xff, 0xfe]), Buffer.from('Fly Away', 'utf16le')])),
    frame('TPE1', Buffer.concat([Buffer.from([3]), Buffer.from('Léo')])),
    frame('TALB', Buffer.concat([Buffer.from([0]), Buffer.from('Notebooks', 'latin1')])),
    frame('APIC', Buffer.concat([Buffer.from([0]), Buffer.from('image/jpeg\0'), Buffer.from([3]), Buffer.from('front\0'), jpg]))));
  const r = readAudioInfo(f);
  assert.deepStrictEqual([r.title, r.artist, r.album, r.picture.mime], ['Fly Away', 'Léo', 'Notebooks', 'image/jpeg']);
  assert.ok(r.picture.data.equals(jpg));
});

test('a FLAC file gives its comments', () => {
  const lines = ['TITLE=Water', 'artist=Vinci'].map((s) => Buffer.concat([le32(Buffer.byteLength(s)), Buffer.from(s)]));
  const comments = Buffer.concat([le32(0), le32(lines.length), ...lines]);
  const f = save('a.flac', Buffer.concat([Buffer.from('fLaC'), Buffer.from([0x84, 0, 0, comments.length]), comments]));
  const r = readAudioInfo(f);
  assert.deepStrictEqual([r.title, r.artist, r.picture], ['Water', 'Vinci', null]);
});

test('an M4A file with its details after the sound is read', () => {
  const atom = (type, ...body) => { const b = Buffer.concat(body); return Buffer.concat([u32(b.length + 8), Buffer.from(type, 'latin1'), b]); };
  const data = (v) => atom('data', Buffer.alloc(8), v);
  const ilst = atom('ilst', atom('\xa9nam', data(Buffer.from('Wings'))), atom('covr', data(jpg)));
  const f = save('a.m4a', Buffer.concat([atom('ftyp', Buffer.from('M4A ')), atom('mdat', Buffer.alloc(5000)), atom('moov', atom('udta', atom('meta', Buffer.alloc(4), ilst)))]));
  const r = readAudioInfo(f);
  assert.strictEqual(r.title, 'Wings');
  assert.ok(r.picture.data.equals(jpg));
});

test('damaged or made-up files give no details and do not crash', () => {
  for (const buf of [Buffer.alloc(0), Buffer.from('ID3'), id3(Buffer.from('TIT2\xff\xff\xff\xff\0\0', 'latin1')), Buffer.concat([Buffer.from('fLaC'), Buffer.alloc(6, 255)]),
    Buffer.concat([u32(16), Buffer.from('ftypM4A '), u32(0), u32(9999999), Buffer.from('moov')]), Buffer.from('OggS OpusTags\xff\xff\xff\xff', 'latin1')]) {
    const r = readAudioInfo(save('x.mp3', buf));
    assert.deepStrictEqual([r.title, r.picture], ['', null]);
  }
});

test('a file is judged by its first bytes, not only its name', () => {
  assert.ok(looksLikeAudio(Buffer.from('ID3\x03\x00'), 'mp3'));
  assert.ok(looksLikeAudio(Buffer.from('OggS'), 'opus'));
  assert.ok(looksLikeAudio(Buffer.from('RIFF1234WAVE'), 'wav'));
  for (const ext of AUDIO_EXT) assert.ok(!looksLikeAudio(Buffer.from('MZ\x90\x00this is a program'), ext), ext);
});

test('a song from a sync folder or backup may only point at a stored sound file', () => {
  const song = (file) => sanitizeData({ items: [{ id: 'a', type: 'link', kind: 'music', created: 1, audio: { file } }] }, {}).items[0].audio;
  assert.ok(song('mind-media://f/abc123.mp3'));
  for (const bad of ['https://example.com/a.mp3', 'file:///etc/passwd', 'mind-media://f/abc.exe']) assert.strictEqual(song(bad), undefined, bad);
});

test('a request for part of a song gets exactly that part', async () => {
  assert.deepStrictEqual(byteRange('bytes=100-', 1000), { start: 100, end: 999 });
  assert.deepStrictEqual(byteRange('bytes=0-9999', 1000), { start: 0, end: 999 });
  assert.deepStrictEqual(byteRange('bytes=-10', 1000), { start: 990, end: 999 });
  assert.strictEqual(byteRange('', 1000), null);
  assert.strictEqual(byteRange('bytes=2000-', 1000), false);
  const f = save('a.mp3', Buffer.from('0123456789'));
  const part = serveRange(f, 'bytes=3-5', {}, require('stream').Readable);
  assert.strictEqual(part.status, 206);
  assert.strictEqual(part.headers.get('content-range'), 'bytes 3-5/10');
  assert.strictEqual(await part.text(), '345');
  assert.strictEqual(await serveRange(f, null, {}, require('stream').Readable).text(), '0123456789');
});

test('a YouTube link gives its video id, and nothing else does', () => {
  const { youtubeId, looksLikeSong } = require('../renderer/youtube');
  for (const url of ['https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=abc', 'https://youtu.be/dQw4w9WgXcQ?t=4', 'https://music.youtube.com/watch?v=dQw4w9WgXcQ', 'https://m.youtube.com/shorts/dQw4w9WgXcQ'])
    assert.strictEqual(youtubeId(url), 'dQw4w9WgXcQ', url);
  for (const url of ['https://youtube.com.evil.test/watch?v=dQw4w9WgXcQ', 'https://vimeo.com/123', 'https://youtube.com/watch?v=short', 'https://youtube.com/@channel', 'javascript:alert(1)', 'not a link'])
    assert.strictEqual(youtubeId(url), '', url);
  assert.ok(looksLikeSong('https://music.youtube.com/watch?v=dQw4w9WgXcQ'));
  assert.ok(looksLikeSong('https://youtu.be/x', 'Song (Official Video)'));
  assert.ok(looksLikeSong('https://youtu.be/x', 'Song', 'Band - Topic'));
  assert.ok(!looksLikeSong('https://youtu.be/x', 'How to fix a bike'));
});

test('a YouTube song from a sync folder may only name a video id', () => {
  const song = (audio) => sanitizeData({ items: [{ id: 'a', type: 'link', kind: 'music', created: 1, audio }] }, {}).items[0].audio;
  assert.ok(song({ yt: 'dQw4w9WgXcQ' }));
  for (const bad of [{ yt: '../../etc' }, { yt: 'dQw4w9WgXcQ?x=1' }, { yt: 'dQw4w9WgXcQ', file: 'file:///etc/passwd' }]) assert.strictEqual(song(bad), undefined);
});

test('the category is read from a YouTube video page', () => {
  const { youtubeCategory } = require('../audio');
  assert.strictEqual(youtubeCategory('<meta itemprop="genre" content="Music">'), 'Music');
  assert.strictEqual(youtubeCategory('{"category":"Music","x":1}'), 'Music');
  assert.strictEqual(youtubeCategory('<html>a consent page</html>'), '');
});

test('the next song follows the order, and a finished song follows the repeat setting', () => {
  const { shuffled, nextSong } = require('../renderer/playqueue');
  const order = ['a', 'b', 'c'];
  assert.strictEqual(nextSong(order, 'a', 1, 'off'), 'b');
  assert.strictEqual(nextSong(order, 'a', -1, 'off'), 'c');
  assert.strictEqual(nextSong(order, 'c', 1, 'off'), 'a'); // the button wraps around
  assert.strictEqual(nextSong(order, 'c', 1, 'off', true), null); // the list is over
  assert.strictEqual(nextSong(order, 'c', 1, 'all', true), 'a');
  assert.strictEqual(nextSong(order, 'b', 1, 'one', true), 'b');
  assert.strictEqual(nextSong(order, 'b', 1, 'one'), 'c'); // pressing next still moves on
  assert.strictEqual(nextSong([], 'a', 1, 'all'), null);
  const mixed = shuffled(['a', 'b', 'c', 'd'], 'c', () => 0);
  assert.strictEqual(mixed[0], 'c');
  assert.deepStrictEqual([...mixed].sort(), ['a', 'b', 'c', 'd']);
});

test('a playlist link and its page give the videos in order', () => {
  const { youtubeListId } = require('../renderer/youtube');
  const { youtubePlaylist } = require('../audio');
  assert.strictEqual(youtubeListId('https://www.youtube.com/playlist?list=PLlEPIMmnOkuOlwEZc-oPww2eW3YrgKPMC'), 'PLlEPIMmnOkuOlwEZc-oPww2eW3YrgKPMC');
  for (const url of ['https://www.youtube.com/watch?v=dQw4w9WgXcQ&list=PLlEPIMmnOkuOlwEZc', 'https://evil.test/playlist?list=PLlEPIMmnOkuOlwEZc', 'https://youtube.com/playlist?list=../x'])
    assert.strictEqual(youtubeListId(url), '', url);
  const html = '<title>Mix &amp; more - YouTube</title> "contentId":"aaaaaaaaaaa" "playlistVideoRenderer":{"videoId":"bbbbbbbbbbb" "contentId":"aaaaaaaaaaa" "contentId":"PLnotavideo12"';
  assert.deepStrictEqual(youtubePlaylist(html), { title: 'Mix & more', ids: ['aaaaaaaaaaa', 'bbbbbbbbbbb'] });
});

test('Spotify and Apple Music links are recognised, and nothing else', () => {
  const { musicLink } = require('../renderer/services');
  const id = '4cOdK2wGLETKBW3PvgPWqT';
  assert.deepStrictEqual(musicLink(`https://open.spotify.com/intl-de/track/${id}?si=x`), { service: 'spotify', kind: 'track', id, country: '' });
  assert.strictEqual(musicLink(`https://open.spotify.com/playlist/${id}`).kind, 'playlist');
  assert.deepStrictEqual(musicLink('https://music.apple.com/in/album/x/1073359412?i=1073359663'), { service: 'apple', kind: 'track', id: '1073359663', country: 'in' });
  assert.strictEqual(musicLink('https://music.apple.com/us/album/x/1073359412').kind, 'album');
  for (const bad of [`https://open.spotify.com.evil.test/track/${id}`, 'https://open.spotify.com/track/short', 'https://music.apple.com/us/playlist/x/pl.abc', 'http://open.spotify.com/track/' + id, 'nothing'])
    assert.strictEqual(musicLink(bad), null, bad);
});

test('a preview may only come from the two services', () => {
  const { appleTracks, spotifyTracks } = require('../renderer/services');
  const r = (previewUrl) => appleTracks({ results: [{ wrapperType: 'track', kind: 'song', trackId: 5, trackName: 'A', previewUrl }] }).tracks[0].preview;
  assert.ok(r('https://audio-ssl.itunes.apple.com/a.m4a'));
  assert.strictEqual(r('https://evil.test/a.m4a'), '');
  assert.deepStrictEqual(spotifyTracks('<html>changed</html>', { kind: 'track' }), { name: '', tracks: [] });
  const song = (audio) => sanitizeData({ items: [{ id: 'a', type: 'link', kind: 'music', created: 1, audio }] }, {}).items[0].audio;
  assert.ok(song({ service: 'apple', id: '5', preview: 'https://audio-ssl.itunes.apple.com/a.m4a' }));
  assert.strictEqual(song({ service: 'apple', id: '5', preview: 'https://evil.test/a.mp3' }), undefined);
});
