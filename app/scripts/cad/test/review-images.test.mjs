// Pictures of a change and images in comments: the PNG pipeline (limits, re-encoding, metadata),
// the names and addresses Arrow writes, the description section, and the commits to the
// review-images branch. Fake GitHub only: no network, no credentials.
import test from 'node:test';
import assert from 'node:assert/strict';
import { deflateSync } from 'node:zlib';
import { LIMITS, commitImages, decodePng, encodePng, imageHost, oneAtATime, preparePictures, reencode } from '../review-images.mjs';
import {
  IMAGES_BRANCH, PICTURES_HEADING, commentImagePath, hostedImage, imageUrl, picturePath, picturesSection, readPictures,
} from '../review-pictures.mjs';
import { withPictures } from '../github.mjs';
import { fakeGitHub } from './fake-github.mjs';

// An independent, deliberately plain PNG writer (filter 0), so the decoder isn't only tested
// against this server's own encoder. extra: [name, bytes] chunks inserted after IHDR.
const CRC = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc = (b) => {
  let c = 0xffffffff;
  for (const x of b) c = CRC[(c ^ x) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
};
function chunk(name, body, broken = false) {
  const out = Buffer.alloc(12 + body.length);
  out.writeUInt32BE(body.length, 0);
  out.write(name, 4, 'latin1');
  Buffer.from(body).copy(out, 8);
  out.writeUInt32BE((crc(out.subarray(4, 8 + body.length)) ^ (broken ? 1 : 0)) >>> 0, 8 + body.length);
  return out;
}
function png({ width = 4, height = 3, channels = 4, depth = 8, interlace = 0, colour, extra = [], data, tail = [], pixel } = {}) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = depth;
  header[9] = colour ?? (channels === 4 ? 6 : 2);
  header[12] = interlace;
  const rows = [];
  for (let y = 0; y < height; y++) {
    rows.push(0);
    for (let x = 0; x < width; x++) rows.push(...(pixel ? pixel(x, y) : [x * 40, y * 60, 90, 255].slice(0, channels)));
  }
  return Buffer.concat([
    Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', header), ...extra.map(([n, b]) => chunk(n, Buffer.from(b))),
    chunk('IDAT', data ?? deflateSync(Buffer.from(rows))), ...tail, chunk('IEND', Buffer.alloc(0)),
  ]);
}
const b64 = (bytes) => bytes.toString('base64');
const names = (bytes) => {
  const out = [];
  for (let at = 8; at < bytes.length; at += 12 + bytes.readUInt32BE(at)) out.push(bytes.toString('latin1', at + 4, at + 8));
  return out;
};
const NOT_PNG = /could not be read/;

test('re-encoding: the pixels survive, every other chunk is dropped, opaque images become RGB', async () => {
  const meta = [['tEXt', 'Author\0Somebody'], ['eXIf', 'MM\0*GPS 37.7N 122.4W'], ['tIME', '\x07\xea\x0c\x11\x0c\x00\x00'],
    ['iTXt', 'Comment\0\0\0\0\0private note'], ['pHYs', '\0\0\x0b\x13\0\0\x0b\x13\x01']];
  const input = png({ extra: meta });
  const out = await reencode(b64(input), 'comment');
  assert.deepEqual(names(out.png), ['IHDR', 'IDAT', 'IEND']);
  assert.doesNotMatch(out.png.toString('latin1'), /Somebody|GPS|private/);
  assert.equal(out.png[25], 2, 'opaque RGBA is stored as RGB');
  const before = await decodePng(input, LIMITS.comment), after = await decodePng(out.png, LIMITS.comment);
  for (let i = 0, j = 0; i < before.pixels.length; i += 4, j += 3) {
    assert.deepEqual([...after.pixels.subarray(j, j + 3)], [...before.pixels.subarray(i, i + 3)]);
  }
  assert.equal(out.sha256, (await import('node:crypto')).createHash('sha256').update(out.png).digest('hex'));
  assert.deepEqual([out.width, out.height], [4, 3]);
  // Translucent pixels keep their alpha.
  const clear = await reencode(b64(png({ pixel: (x) => [10, 20, 30, x * 60] })), 'comment');
  assert.equal(clear.png[25], 6);
  // Every filter type decodes (the encoder picks per row; a second pass is stable).
  const noisy = png({ width: 37, height: 29, pixel: (x, y) => [(x * 7 + y * 13) & 255, (x * x + y) & 255, (y * 31) & 255, 255] });
  const once = await reencode(b64(noisy), 'picture');
  const twice = await reencode(b64(once.png), 'picture');
  assert.equal(twice.sha256, once.sha256);
  assert.deepEqual((await decodePng(twice.png, LIMITS.picture)).pixels, (await decodePng(once.png, LIMITS.picture)).pixels);
});

test('limits: size before decoding, pixel size from the header before inflating, exact inflated length', async () => {
  const big = 'A'.repeat(Math.ceil(LIMITS.picture.bytes / 3) * 4 + 4);
  await assert.rejects(reencode(big, 'picture'), /too large to attach/);
  // A header that claims 5000 × 5000 with a tiny IDAT is refused on its size, not inflated.
  await assert.rejects(reencode(b64(png({ width: 5000, height: 5000, data: deflateSync(Buffer.alloc(10)) })), 'comment'), /up to 2048 pixels/);
  await assert.rejects(reencode(b64(png({ width: 1601, height: 10 })), 'picture'), /up to 1600 pixels/);
  // Inflating more than the header allows (a decompression bomb) or less (truncated) is refused.
  const bomb = deflateSync(Buffer.alloc(50 * 1024 * 1024));
  await assert.rejects(reencode(b64(png({ width: 100, height: 100, data: bomb })), 'comment'), NOT_PNG);
  await assert.rejects(reencode(b64(png({ data: deflateSync(Buffer.alloc(10)) })), 'comment'), NOT_PNG);
  // The stored PNG has its own cap: noise that fits the upload limit can't be a picture of a change.
  let seed = 2463534242;
  const random = () => {
    seed ^= seed << 13; seed >>>= 0; seed ^= seed >>> 17; seed ^= seed << 5; seed >>>= 0;
    return seed & 255;
  };
  const noise = png({ width: 500, height: 380, channels: 3, pixel: () => [random(), random(), random()] });
  assert(noise.length < LIMITS.picture.bytes && noise.length > LIMITS.picture.out, String(noise.length));
  await assert.rejects(reencode(b64(noise), 'picture'), /too large to attach/);
  assert.equal(LIMITS.comment.side, 2048);
});

test('cost: images are re-encoded one at a time server-wide, with a short line; level 9 only to fit a size cap', async () => {
  let running = 0, most = 0;
  const slow = () => oneAtATime(async () => {
    most = Math.max(most, ++running);
    await new Promise((resolve) => setTimeout(resolve, 5));
    running--;
    return 'done';
  }, 3);
  const three = [slow(), slow(), slow()];
  // A fourth while three wait or run is refused at once (503), not queued without end.
  await assert.rejects(slow(), (e) => e.status === 503 && /busy with other images/.test(e.message));
  assert.deepEqual(await Promise.all(three), ['done', 'done', 'done']);
  assert.equal(most, 1, 'never two at once');
  // A failure lets the next one through.
  await assert.rejects(oneAtATime(async () => { throw Error('bad image'); }), /bad image/);
  assert.equal(await slow(), 'done');
  // zlib's default level first; level 9 only when a cap isn't met, and never a bigger result.
  const pixels = Buffer.alloc(64 * 48 * 4);
  for (let i = 0; i < pixels.length; i++) pixels[i] = (i * 7 + (i >> 9) * 13) & 255;
  const image = { width: 64, height: 48, channels: 4, pixels };
  const quick = await encodePng(image), capped = await encodePng(image, { max: 1 });
  assert(capped.length <= quick.length);
  assert.deepEqual((await decodePng(capped, LIMITS.comment)).pixels, (await decodePng(quick, LIMITS.comment)).pixels);
});

test('decoding refuses anything but plain 8-bit truecolour PNG', async () => {
  const good = png();
  const bad = {
    'not base64': '***',
    'empty': '',
    'a JPEG': b64(Buffer.from([0xff, 0xd8, 0xff, 0xe0, ...Array(80).fill(0)])),
    'a GIF': b64(Buffer.concat([Buffer.from('GIF89a'), Buffer.alloc(80)])),
    'truncated': b64(good.subarray(0, good.length - 6)),
    'a broken CRC': b64(Buffer.concat([good.subarray(0, 33), chunk('IDAT', deflateSync(Buffer.alloc(51)), true), chunk('IEND', Buffer.alloc(0))])),
    'data after IEND': b64(Buffer.concat([good, Buffer.from('trailing')])),
    'an unknown critical chunk': b64(png({ extra: [['ABCD', 'x']] })),
    'IDAT split by another chunk': b64(png({ tail: [chunk('tEXt', 'a\0b'), chunk('IDAT', deflateSync(Buffer.alloc(1)))] })),
    'a bad filter byte': b64(png({ width: 1, height: 1, data: deflateSync(Buffer.from([9, 1, 2, 3, 4])) })),
    'zero width': b64(png({ width: 0, height: 3, data: deflateSync(Buffer.alloc(3)) })),
  };
  for (const [what, data] of Object.entries(bad)) await assert.rejects(reencode(data, 'comment'), NOT_PNG, what);
  for (const [what, over] of Object.entries({ interlaced: { interlace: 1 }, '16-bit': { depth: 16 }, palette: { colour: 3 }, grey: { colour: 0 } })) {
    await assert.rejects(reencode(b64(png(over)), 'comment'), /ordinary PNG, JPEG or WebP/, what);
  }
  await assert.rejects(reencode(b64(good), 'thumbnail'), /Unknown image kind/);
});

test('names and addresses: only Arrow’s submissions forks, the review-images branch and the two folder shapes', () => {
  const head = 'a'.repeat(40), sha = 'f'.repeat(64);
  const path = picturePath(head, 'iso', 'after', sha);
  assert.equal(path, 'proposals/' + head + '/iso-after-' + 'f'.repeat(16) + '.png');
  assert.equal(commentImagePath(84, sha), 'pulls/84/' + 'f'.repeat(16) + '.png');
  const url = imageUrl('caribou', path);
  assert.equal(url, 'https://raw.githubusercontent.com/Arrow-air/cad-submissions-caribou/' + IMAGES_BRANCH + '/' + path);
  assert.deepEqual(hostedImage(url), { project: 'caribou', kind: 'picture', head, view: 'iso', state: 'after' });
  assert.deepEqual(hostedImage(imageUrl('caribou', commentImagePath(84, sha)), 'caribou'), { project: 'caribou', kind: 'comment', number: 84 });
  assert.equal(hostedImage(url, 'quiver'), null, 'another project’s fork');
  for (const other of [
    url.replace('cad-submissions-caribou', 'project-caribou'), url.replace('Arrow-air', 'mallory'), url.replace(IMAGES_BRANCH, 'main'),
    url.replace('https:', 'http:'), url + '?x=1', url.replace('.png', '.svg'), url.replace('/iso-', '/top-'), url.replace('proposals/', 'proposals/../'),
    url.replace('raw.githubusercontent.com', 'raw.githubusercontent.com.evil.example'), 'https://github.com/Arrow-air/cad-submissions-caribou/raw/review-images/' + path,
    imageUrl('caribou', 'pulls/0/' + 'f'.repeat(16) + '.png'), 42, null,
  ]) assert.equal(hostedImage(other), null, String(other));
  assert.throws(() => picturePath('a'.repeat(39), 'iso', 'after', sha), /picture name/);
  assert.throws(() => picturePath(head, 'top', 'after', sha), /picture name/);
  assert.throws(() => commentImagePath(-1, sha), /image name/);
  assert.throws(() => imageUrl('../x', path), /Unknown project/);
});

const head = '1'.repeat(40);
const six = () => ['iso', 'facing'].flatMap((view) => ['before', 'after', 'overlay'].map((state, i) =>
  ({ view, state, path: picturePath(head, view, state, String(i + (view === 'iso' ? 0 : 3)).repeat(64)) })));

test('the description section: a table GitHub shows inline, read back only from Arrow’s addresses', () => {
  const section = picturesSection({ project: 'caribou', head, pictures: six(), linked: { part: 'ST-MOUNT-004 BatGuide_v4_B <b>[x](y)', of: 6 } });
  assert(section.startsWith(PICTURES_HEADING + '\n\n| Before | After | Overlay |\n| --- | --- | --- |\n| ![Before, iso view](https://raw.githubusercontent.com/'));
  assert.match(section, /\| !\[Before, facing the change\]\(https:\/\/raw/);
  assert.match(section, /<sub>ST-MOUNT-004 BatGuide_v4_B b x \(y\): 1 of 6 placements shown\. Overlay: /);
  assert.doesNotMatch(section.split('<sub>')[1].split('</sub>')[0], /[<>[\]]/, 'the part name is plain text');
  const read = readPictures('Why: cable path.\n\n' + section + '\n\n---\nProposed by Ada via Arrow Shared CAD.', 'caribou');
  assert.equal(read.head, head);
  assert.deepEqual(read.images.map((i) => i.view + ':' + i.state),
    ['iso:before', 'iso:after', 'iso:overlay', 'facing:before', 'facing:after', 'facing:overlay']);
  assert.equal(readPictures(section, 'quiver'), null, 'only this project’s fork');
  assert.equal(readPictures('No pictures here.', 'caribou'), null);
  assert.equal(readPictures(null, 'caribou'), null);
  // Edited descriptions: foreign images, other commits, images outside the section and repeats are dropped.
  const other = picturePath('2'.repeat(40), 'iso', 'before', '9'.repeat(64));
  const edited = [PICTURES_HEADING, '![tracker](https://evil.example/pixel.png)', '![x](' + imageUrl('caribou', six()[1].path) + ')',
    '![y](' + imageUrl('caribou', other) + ')', '![z](' + imageUrl('caribou', six()[1].path) + ')',
    '![c](' + imageUrl('caribou', commentImagePath(5, '8'.repeat(64))) + ')', '### Something else', '![w](' + imageUrl('caribou', six()[0].path) + ')'].join('\n');
  assert.deepEqual(readPictures(edited, 'caribou'), { head, images: [{ url: imageUrl('caribou', six()[1].path), view: 'iso', state: 'after' }] });
  // Where the section goes: before the change summary, else after the person's own words.
  assert.equal(withPictures('Text\n\n### Engineering change summary\nx', 'P'), 'Text\n\nP\n\n### Engineering change summary\nx');
  assert.equal(withPictures('Text  ', 'P'), 'Text\n\nP');
  assert.equal(withPictures('', 'P'), 'P');
  assert.equal(withPictures('Text', ''), 'Text');
});

test('pictures of a change: Before, After and Overlay for each view, all decodable, or nothing is published', async () => {
  const data = b64(png({ width: 64, height: 48 }));
  const set = (over = {}) => ['iso', 'facing'].flatMap((view) => ['before', 'after', 'overlay'].map((state) => ({ view, state, data, ...over })));
  const ok = await preparePictures({ images: set(), linked: { part: 'ST-MOUNT-004 BatGuide_v4_B', of: 6 } });
  assert.equal(ok.images.length, 6);
  assert.deepEqual(ok.linked, { part: 'ST-MOUNT-004 BatGuide_v4_B', of: 6 });
  assert.equal((await preparePictures({ images: set().slice(0, 3) })).images.length, 3, 'iso alone is enough');
  const refused = /could not be read, so nothing was published/;
  for (const offered of [
    null, {}, { images: [] }, { images: set().slice(3) }, { images: set().slice(0, 2) }, { images: [...set(), set()[0]] },
    { images: set().map((x, i) => (i ? x : { ...x, state: 'during' })) }, { images: set().map((x, i) => (i ? x : { ...x, data: 'AAAA' })) },
    { images: set(), linked: { part: 'x', of: 1 } }, { images: set(), linked: { part: '', of: 6 } }, { images: [...set(), ...set()] },
  ]) await assert.rejects(preparePictures(offered), refused, JSON.stringify(offered)?.slice(0, 80));
});

const fork = { full: 'Arrow-air/cad-submissions-quiver', id: 1498783466, owner: { login: 'Arrow-air', id: 95196043 },
  parent: { full_name: 'Arrow-air/project-quiver', id: 899092559 } };
const upstream = { full: 'Arrow-air/project-quiver', id: 899092559, owner: { login: 'Arrow-air', id: 95196043 } };

test('storing: an orphan branch with a README first, then one fast-forward commit per upload; nothing else moves', async () => {
  const gh = fakeGitHub({ repos: [upstream, fork] });
  gh.seed(upstream.full, 'main', { 'cad/solidcraft/plate.json': '{}' });
  const a = { path: 'pulls/7/' + 'a'.repeat(16) + '.png', png: png() }, b = { path: 'pulls/7/' + 'b'.repeat(16) + '.png', png: png({ width: 2 }) };
  const first = await commitImages({ token: 'fork', repo: fork.full, files: [a], message: 'one', fetchImpl: gh.fetchImpl });
  assert.equal(first.added, 1);
  assert.deepEqual([...gh.files(fork.full, IMAGES_BRANCH).keys()].sort(), ['README.md', a.path]);
  assert.match(gh.files(fork.full, IMAGES_BRANCH).get('README.md').toString(), /never merged/);
  const second = await commitImages({ token: 'fork', repo: fork.full, files: [a, b], message: 'two', fetchImpl: gh.fetchImpl });
  assert.equal(second.added, 2);
  assert.deepEqual(gh.files(fork.full, IMAGES_BRANCH).get(b.path), b.png);
  // The same files again: blobs and a tree, but no new commit and the branch stays.
  const moves = () => gh.calls.filter((c) => c.method === 'PATCH' || (c.method === 'POST' && /\/git\/(commits|refs)$/.test(c.path))).length;
  const before = moves();
  assert.deepEqual(await commitImages({ token: 'fork', repo: fork.full, files: [b], message: 'again', fetchImpl: gh.fetchImpl }), { commit: second.commit, added: 0 });
  assert.equal(moves(), before);
  // Every write is to the fork's Git database or its review-images ref, with the fork token.
  for (const c of gh.calls) {
    assert.equal(c.token, 'fork');
    assert(c.path.startsWith('/repos/' + fork.full + '/git/'), c.path);
    if (c.method === 'PATCH') assert.equal(c.path, '/repos/' + fork.full + '/git/refs/heads/' + IMAGES_BRANCH);
    if (c.path.endsWith('/git/refs')) assert.equal(c.body.ref, 'refs/heads/' + IMAGES_BRANCH);
    if (c.method === 'PATCH') assert.equal(c.body.force, false);
  }
  assert.equal(gh.refs.get(fork.full).size, 2, 'main and review-images only');
});

test('storing: a branch moved meanwhile is read again; GitHub storing other bytes or failing stops it', async () => {
  const gh = fakeGitHub({ repos: [upstream, fork] });
  const file = { path: 'pulls/7/' + 'c'.repeat(16) + '.png', png: png() };
  await commitImages({ token: 'fork', repo: fork.full, files: [file], message: 'one', fetchImpl: gh.fetchImpl });
  let raced = false;
  const racing = async (url, opts) => {
    if (!raced && opts.method === 'PATCH') {
      raced = true;
      await commitImages({ token: 'fork', repo: fork.full, files: [{ ...file, path: 'pulls/8/' + 'd'.repeat(16) + '.png' }], message: 'other', fetchImpl: gh.fetchImpl });
    }
    return gh.fetchImpl(url, opts);
  };
  const next = { path: 'pulls/7/' + 'e'.repeat(16) + '.png', png: png({ width: 3 }) };
  await commitImages({ token: 'fork', repo: fork.full, files: [next], message: 'two', fetchImpl: racing });
  assert.deepEqual([...gh.files(fork.full, IMAGES_BRANCH).keys()].sort(), ['README.md', file.path, 'pulls/8/' + 'd'.repeat(16) + '.png', next.path].sort());
  const liar = async (url, opts) => (opts.method === 'POST' && url.endsWith('/git/blobs') ? Response.json({ sha: 'f'.repeat(40) }) : gh.fetchImpl(url, opts));
  await assert.rejects(commitImages({ token: 'fork', repo: fork.full, files: [next], message: 'x', fetchImpl: liar }), /different image bytes/);
  const down = async () => new Response('{}', { status: 500 });
  await assert.rejects(commitImages({ token: 'fork', repo: fork.full, files: [next], message: 'x', fetchImpl: down }), /refused to store/);
});

test('the host: pictures under the proposed commit, comment images under the pull request, an hourly limit per person', async () => {
  const gh = fakeGitHub({ repos: [upstream, fork] });
  const grants = [];
  const host = imageHost({
    grants: async (project, side, work) => {
      grants.push(project + ':' + side);
      return work('fork');
    },
    fetchImpl: gh.fetchImpl, perHour: 6,
  });
  const data = b64(png({ width: 64, height: 48 }));
  const prepared = await preparePictures({ images: ['before', 'after', 'overlay'].map((state) => ({ view: 'iso', state, data })) });
  const section = await host.pictures('quiver', head, prepared);
  const read = readPictures(section, 'quiver');
  assert.equal(read.images.length, 3);
  const stored = gh.files(fork.full, IMAGES_BRANCH);
  for (const image of read.images) {
    const path = image.url.split('/' + IMAGES_BRANCH + '/')[1];
    assert(path.startsWith('proposals/' + head + '/'));
    assert.deepEqual(names(stored.get(path)), ['IHDR', 'IDAT', 'IEND']);
  }
  const images = await host.prepareComment('github:23', [data, data]);
  const markdown = await host.comment('quiver', 45, images);
  assert.equal(markdown, ['Image 1', 'Image 2'].map((alt) => '![' + alt + '](' + imageUrl('quiver', commentImagePath(45, images[0].sha256)) + ')').join('\n'));
  assert(gh.files(fork.full, IMAGES_BRANCH).has(commentImagePath(45, images[0].sha256)));
  assert.deepEqual([...new Set(grants)], ['quiver:fork']);
  // Six an hour in this host: four more fit, then the limit, counted before decoding.
  await host.prepareComment('github:23', [data, data, data, data]);
  await assert.rejects(host.prepareComment('github:23', ['not even base64']), /most images Arrow takes/);
  assert.equal((await host.prepareComment('github:24', [data])).length, 1, 'per person');
  await assert.rejects(host.prepareComment('github:25', Array(6).fill(data)), /up to 5 images/);
  await assert.rejects(host.prepareComment('github:25', []), /Attach an image/);
  await assert.rejects(host.prepareComment('github:25', 'x'), /Attach an image/);
  const failing = imageHost({ grants: async (p, s, work) => work('fork'), fetchImpl: async () => new Response('{}', { status: 500 }) });
  await assert.rejects(failing.comment('quiver', 45, images), /couldn’t store your images on GitHub, so nothing was posted/);
  assert.throws(() => imageHost({}), /needs Arrow’s GitHub App/);
});

test('the browser’s pictures fit: a rendered 800 × 560 frame is well under the stored cap', async () => {
  // A flat background with a few shaded faces, like a render of a part.
  const frame = png({ width: 800, height: 560, channels: 4, pixel: (x, y) => {
    const inside = x > 260 && x < 540 && y > 140 && y < 420;
    const face = inside ? (x - 260 < y - 140 ? [196, 202, 212] : [150, 158, 170]) : [38, 43, 52];
    return [...face, 255];
  } });
  const out = await encodePng(await decodePng(frame, LIMITS.picture));
  assert(out.length < 40 * 1024, String(out.length));
});
