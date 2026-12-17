// Pictures of a change and images in review comments, stored where GitHub can show them: the
// review-images branch of Arrow's submissions fork (review-pictures.mjs names the files).
//
// Every image is untrusted input. The browser decodes what the person picked (PNG, JPEG or WebP)
// with its own decoders and sends a PNG; this server accepts PNG only and never hosts the bytes it
// received. It checks the size before decoding, decodes strictly (8-bit RGB or RGBA, not interlaced;
// the pixel size from the header is capped before anything is inflated, and inflating stops at the
// exact expected length), drops every other chunk (text, EXIF, colour profiles, times), and encodes
// a new PNG from the pixels. Only Node's zlib: no native image library in the app image.
//
// Writes go through Arrow's GitHub App installation on the submissions fork (contents: write, the
// grant publishing.mjs already uses for the "Submit through Arrow" branches), never to a proposal
// branch and never to the project's own repository.
import { createHash } from 'node:crypto';
import { promisify } from 'node:util';
import { deflate, inflate } from 'node:zlib';
import {
  COMMENT_IMAGE_LIMIT, IMAGES_BRANCH, PICTURE_LIMIT, PICTURE_STATES, PICTURE_VIEWS,
  commentImagePath, commentImagesMarkdown, imagesRepo, picturePath, picturesSection,
} from './review-pictures.mjs';

const inflateAsync = promisify(inflate);
const deflateAsync = promisify(deflate);

// bytes: the PNG received (before decoding); side: the most pixels either way; out: the PNG stored.
export const LIMITS = {
  picture: { bytes: 600 * 1024, side: 1600, out: 450 * 1024 },
  comment: { bytes: 2.5 * 1024 * 1024, side: 2048, out: 3 * 1024 * 1024 },
};

const fail = (message, status = 400) => {
  throw Object.assign(Error(message), { status });
};
const NOT_PNG = 'This image could not be read. Use PNG, JPEG or WebP.';
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
// The id GitHub gives these bytes as a blob, to check it stored exactly them.
const gitBlob = (bytes) => createHash('sha1').update('blob ' + bytes.length + '\0').update(bytes).digest('hex');

const SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const CRC_TABLE = new Uint32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
function crc32(...parts) {
  let c = 0xffffffff;
  for (const part of parts) for (let i = 0; i < part.length; i++) c = CRC_TABLE[(c ^ part[i]) & 255] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}
// The app server also serves the site: let other requests through every 64 rows.
const breathe = () => new Promise((resolve) => setImmediate(resolve));
const paeth = (a, b, c) => {
  const p = a + b - c, pa = Math.abs(p - a), pb = Math.abs(p - b), pc = Math.abs(p - c);
  return pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
};

/**
 * The pixels of a PNG, or a 400 error. Accepts 8-bit truecolour with or without alpha, not
 * interlaced: what browsers' canvas encoders write. `side` caps width and height, checked from the
 * header before anything is inflated.
 */
export async function decodePng(bytes, { side }) {
  if (!Buffer.isBuffer(bytes) || bytes.length < 57 || !bytes.subarray(0, 8).equals(SIGNATURE)) fail(NOT_PNG);
  let at = 8, header = null, ended = false, chunks = 0, afterData = false;
  const data = [];
  while (at < bytes.length) {
    if (++chunks > 2048 || at + 12 > bytes.length) fail(NOT_PNG);
    const length = bytes.readUInt32BE(at);
    if (length > bytes.length - at - 12) fail(NOT_PNG);
    const type = bytes.subarray(at + 4, at + 8), body = bytes.subarray(at + 8, at + 8 + length);
    if (crc32(type, body) !== bytes.readUInt32BE(at + 8 + length)) fail(NOT_PNG);
    const name = type.toString('latin1');
    at += 12 + length;
    if (!/^[A-Za-z]{4}$/.test(name)) fail(NOT_PNG);
    if (!header) {
      if (name !== 'IHDR' || length !== 13) fail(NOT_PNG);
      header = { width: body.readUInt32BE(0), height: body.readUInt32BE(4), depth: body[8], colour: body[9] };
      if (body[10] !== 0 || body[11] !== 0) fail(NOT_PNG);
      if (body[12] !== 0 || header.depth !== 8 || ![2, 6].includes(header.colour)) {
        fail('Save this image as an ordinary PNG, JPEG or WebP and try again.');
      }
      if (!header.width || !header.height) fail(NOT_PNG);
      if (header.width > side || header.height > side) fail('This image is too large: up to ' + side + ' pixels each way.');
      continue;
    }
    if (name === 'IHDR') fail(NOT_PNG);
    if (name === 'IDAT') {
      if (afterData) fail(NOT_PNG);
      data.push(body);
      continue;
    }
    if (data.length) afterData = true;
    if (name === 'IEND') {
      if (length !== 0 || at !== bytes.length) fail(NOT_PNG);
      ended = true;
      break;
    }
    // A suggested palette for truecolour is allowed and ignored; any other critical chunk is not.
    if (name !== 'PLTE' && name[0] === name[0].toUpperCase()) fail(NOT_PNG);
    // Ancillary chunks (text, EXIF, colour profiles, times and the rest) are dropped.
  }
  if (!header || !ended || !data.length) fail(NOT_PNG);
  const { width, height } = header;
  const channels = header.colour === 6 ? 4 : 3;
  const stride = width * channels, expected = height * (stride + 1);
  let raw;
  try {
    raw = await inflateAsync(Buffer.concat(data), { maxOutputLength: expected });
  } catch {
    fail(NOT_PNG);
  }
  if (raw.length !== expected) fail(NOT_PNG);
  const pixels = Buffer.alloc(height * stride);
  for (let y = 0; y < height; y++) {
    if ((y & 63) === 63) await breathe();
    const filter = raw[y * (stride + 1)];
    if (filter > 4) fail(NOT_PNG);
    const from = y * (stride + 1) + 1, row = y * stride, up = row - stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= channels ? pixels[row + x - channels] : 0;
      const b = y ? pixels[up + x] : 0;
      const c = y && x >= channels ? pixels[up + x - channels] : 0;
      const v = raw[from + x];
      pixels[row + x] = (filter === 0 ? v : filter === 1 ? v + a : filter === 2 ? v + b
        : filter === 3 ? v + ((a + b) >> 1) : v + paeth(a, b, c)) & 255;
    }
  }
  return { width, height, channels, pixels };
}

function chunk(name, body) {
  const out = Buffer.alloc(12 + body.length);
  out.writeUInt32BE(body.length, 0);
  out.write(name, 4, 'latin1');
  body.copy(out, 8);
  out.writeUInt32BE(crc32(out.subarray(4, 8), body), 8 + body.length);
  return out;
}

/**
 * A new PNG of these pixels and nothing else: RGB when every pixel is opaque, else RGBA.
 * Compressed at zlib's default level. Level 9 searches far longer for little gain, and on pixels
 * chosen to defeat it took 15.6 s for one 2048-pixel image instead of 0.6 s (on the zlib thread pool
 * the app's file reads and DNS lookups share), so it runs only when `max` bytes aren't met otherwise.
 */
export async function encodePng({ width, height, channels, pixels }, { max = Infinity } = {}) {
  let opaque = channels === 4;
  for (let i = 3; opaque && i < pixels.length; i += 4) opaque = pixels[i] === 255;
  const ch = opaque ? 3 : channels;
  const source = opaque ? Buffer.alloc(width * height * 3) : pixels;
  if (opaque) for (let i = 0, j = 0; i < pixels.length; i += 4, j += 3) pixels.copy(source, j, i, i + 3);
  // Each row with the filter that leaves the smallest sum of signed bytes (libpng's heuristic).
  const stride = width * ch, filtered = Buffer.alloc(height * (stride + 1)), trial = Buffer.alloc(stride);
  for (let y = 0; y < height; y++) {
    if ((y & 63) === 63) await breathe();
    const row = y * stride, up = row - stride, out = y * (stride + 1);
    let best = Infinity;
    for (let f = 0; f < 5; f++) {
      let sum = 0;
      for (let x = 0; x < stride; x++) {
        const a = x >= ch ? source[row + x - ch] : 0, b = y ? source[up + x] : 0, c = y && x >= ch ? source[up + x - ch] : 0;
        const v = (source[row + x] - (f === 0 ? 0 : f === 1 ? a : f === 2 ? b : f === 3 ? (a + b) >> 1 : paeth(a, b, c))) & 255;
        trial[x] = v;
        sum += v < 128 ? v : 256 - v;
      }
      if (sum < best) {
        best = sum;
        filtered[out] = f;
        trial.copy(filtered, out + 1);
      }
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header[8] = 8;
  header[9] = ch === 4 ? 6 : 2;
  const png = (idat) => Buffer.concat([SIGNATURE, chunk('IHDR', header), chunk('IDAT', idat), chunk('IEND', Buffer.alloc(0))]);
  const quick = png(await deflateAsync(filtered, { level: 6, memLevel: 8 }));
  if (quick.length <= max) return quick;
  const small = png(await deflateAsync(filtered, { level: 9, memLevel: 9 }));
  return small.length < quick.length ? small : quick;
}

// One image at a time for the whole server, with a short line behind it. Each re-encode holds about
// 50 MB and a zlib thread, so requests in parallel would slow every page; more than WAITING images
// waiting is refused for now instead of queueing without end.
const WAITING = 12;
let line = Promise.resolve(), waiting = 0;
export async function oneAtATime(work, limit = WAITING) {
  if (waiting >= limit) fail('Arrow is busy with other images right now. Try again in a minute.', 503);
  waiting++;
  const before = line;
  let done;
  line = new Promise((resolve) => { done = resolve; });
  try {
    await before;
    return await work();
  } finally {
    waiting--;
    done();
  }
}

/**
 * A PNG from the browser (base64) decoded and encoded again, within the limits for its kind
 * ('picture' or 'comment'). Returns the new bytes, their SHA-256 and the pixel size.
 */
export async function reencode(base64, kind) {
  const limit = LIMITS[kind];
  if (!limit) fail('Unknown image kind.');
  if (typeof base64 !== 'string' || !base64) fail(NOT_PNG);
  if (base64.length > Math.ceil(limit.bytes / 3) * 4) fail('This image is too large to attach. Use a smaller one.');
  if (base64.length % 4 || !/^[A-Za-z0-9+/]+={0,2}$/.test(base64)) fail(NOT_PNG);
  const input = Buffer.from(base64, 'base64');
  if (input.length > limit.bytes) fail('This image is too large to attach. Use a smaller one.');
  const image = await decodePng(input, limit);
  const png = await encodePng(image, { max: limit.out });
  if (png.length > limit.out) fail('This image is too large to attach. Use a smaller one.');
  return { png, sha256: sha256(png), width: image.width, height: image.height };
}

const PICTURES = 'The pictures of the change could not be read, so nothing was published. Try again, or propose without pictures.';

/**
 * Pictures of a change from the browser, before any GitHub write: Before, After and Overlay for
 * each view (iso, facing), re-encoded. linked: {part, of} when one placement of a linked part is
 * framed; the part is plain text.
 */
export async function preparePictures(offered) {
  const images = offered?.images;
  if (!Array.isArray(images) || !images.length || images.length > PICTURE_LIMIT) fail(PICTURES);
  const views = new Set(), seen = new Set();
  for (const item of images) {
    const key = item?.view + ':' + item?.state;
    if (!PICTURE_VIEWS.includes(item?.view) || !PICTURE_STATES.includes(item?.state) || seen.has(key)) fail(PICTURES);
    seen.add(key);
    views.add(item.view);
  }
  if (!views.has('iso') || [...views].some((view) => PICTURE_STATES.some((state) => !seen.has(view + ':' + state)))) fail(PICTURES);
  const prepared = [];
  for (const item of images) {
    try {
      prepared.push({ view: item.view, state: item.state, ...(await oneAtATime(() => reencode(item.data, 'picture'))) });
    } catch (e) {
      if (e.status === 503) throw e;
      fail(PICTURES);
    }
  }
  let linked = null;
  if (offered.linked != null) {
    const { part, of } = offered.linked;
    if (typeof part !== 'string' || !part.trim() || part.length > 120 || !Number.isSafeInteger(of) || of < 2 || of > 4096) fail(PICTURES);
    linked = { part, of };
  }
  return { images: prepared, linked };
}

// GitHub's REST API with one installation token, as the rest of Shared CAD calls it.
function github(token, fetchImpl) {
  return async (path, { method, body, missing = false } = {}) => {
    let response;
    try {
      response = await fetchImpl('https://api.github.com' + path, {
        method: method || (body ? 'POST' : 'GET'),
        redirect: 'error',
        signal: AbortSignal.timeout(30000),
        headers: {
          Authorization: 'Bearer ' + token, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28',
          'User-Agent': 'Arrow-Shared-CAD', ...(body ? { 'Content-Type': 'application/json' } : {}),
        },
        body: body ? JSON.stringify(body) : undefined,
      });
    } catch {
      fail('GitHub did not respond while storing the images.', 503);
    }
    if (missing && response.status === 404) return null;
    if (!response.ok) fail('GitHub refused to store the images.', response.status === 409 || response.status === 422 ? 409 : 502);
    return response.json();
  };
}
const oid = (s) => (typeof s === 'string' && /^[0-9a-f]{40}$/.test(s) ? s : fail('Unexpected GitHub response.', 502));

const README = [
  '# Pictures for Arrow Shared CAD reviews',
  '',
  'Pictures of proposed CAD changes and images attached to review comments, shown in pull requests to',
  'the Arrow-air project repositories. Arrow’s app writes this branch; it decodes and re-encodes every',
  'image first. Nothing here is part of a design, and this branch is never merged.',
  '',
  '- `proposals/<commit>/`: Before, After and Overlay of a proposed commit',
  '- `pulls/<number>/`: images attached to comments on that pull request',
  '',
].join('\n');

/**
 * Adds files to the review-images branch of `repo` in one commit (the branch starts empty, with a
 * README, the first time). Files already there are left as they are; a branch someone else moved
 * meanwhile is read again, up to three times. Never force-pushes. files: [{path, png}].
 */
export async function commitImages({ token, repo, files, message, fetchImpl = globalThis.fetch }) {
  const api = github(token, fetchImpl), root = '/repos/' + repo;
  for (let attempt = 0; attempt < 3; attempt++) {
    const ref = await api(root + '/git/ref/heads/' + IMAGES_BRANCH, { missing: true });
    if (ref && ref.object?.type !== 'commit') fail('Unexpected pictures branch.', 502);
    const parent = ref ? oid(ref.object.sha) : null;
    const base = parent ? oid((await api(root + '/git/commits/' + parent)).tree?.sha) : null;
    const entries = [];
    for (const file of parent ? files : [{ path: 'README.md', png: Buffer.from(README) }, ...files]) {
      const blob = await api(root + '/git/blobs', { body: { content: file.png.toString('base64'), encoding: 'base64' } });
      if (oid(blob.sha) !== gitBlob(file.png)) fail('GitHub stored different image bytes.', 502);
      entries.push({ path: file.path, mode: '100644', type: 'blob', sha: blob.sha });
    }
    const tree = oid((await api(root + '/git/trees', { body: base ? { base_tree: base, tree: entries } : { tree: entries } })).sha);
    if (tree === base) return { commit: parent, added: 0 };
    const commit = oid((await api(root + '/git/commits', { body: { message, tree, parents: parent ? [parent] : [] } })).sha);
    try {
      if (parent) await api(root + '/git/refs/heads/' + IMAGES_BRANCH, { method: 'PATCH', body: { sha: commit, force: false } });
      else await api(root + '/git/refs', { body: { ref: 'refs/heads/' + IMAGES_BRANCH, sha: commit } });
      return { commit, added: files.length };
    } catch (e) {
      if (e.status !== 409) throw e; // Someone else moved the branch: read it again.
    }
  }
  fail('GitHub was busy storing the images. Try again.', 503);
}

/**
 * Hosting for one app server: pictures of proposals and images in comments, written with Arrow's
 * installation on the project's submissions fork. `grants` is publishing.mjs's installationGrants.
 * Comment images: at most `perHour` per person an hour (in memory, single replica), counted before
 * anything is decoded.
 */
export function imageHost({ grants, fetchImpl = globalThis.fetch, perHour = 20, now = Date.now } = {}) {
  if (typeof grants !== 'function') throw Error('Image hosting needs Arrow’s GitHub App.');
  const used = new Map();
  const store = (project, files, message) =>
    grants(project, 'fork', (token) => commitImages({ token, repo: imagesRepo(project), files, message, fetchImpl }));

  function allow(actor, count) {
    const t = now();
    for (const [key, slot] of used) if (slot.until <= t) used.delete(key);
    const slot = used.get(actor) || { n: 0, until: t + 3600000 };
    if (slot.n + count > perHour || (!used.has(actor) && used.size >= 5000)) {
      fail('You’ve attached the most images Arrow takes from one person in an hour. Try again later, or add them on GitHub.', 429);
    }
    slot.n += count;
    used.set(actor, slot);
  }

  return {
    /** Stores a proposal's pictures (preparePictures) for its commit; returns the description section. */
    async pictures(project, head, prepared) {
      const shown = prepared.images.map((p) => ({ view: p.view, state: p.state, path: picturePath(head, p.view, p.state, p.sha256), png: p.png }));
      await store(project, shown, 'Pictures of the change at ' + head.slice(0, 12));
      return picturesSection({ project, head, pictures: shown, linked: prepared.linked });
    },
    /** Images attached to a comment, re-encoded, before any GitHub request. actor: 'github:<id>'. */
    async prepareComment(actor, offered) {
      if (!Array.isArray(offered) || !offered.length) fail('Attach an image first.');
      if (offered.length > COMMENT_IMAGE_LIMIT) fail('Attach up to ' + COMMENT_IMAGE_LIMIT + ' images to one comment.');
      allow(actor, offered.length);
      const images = [];
      for (const data of offered) images.push(await oneAtATime(() => reencode(data, 'comment')));
      return images;
    },
    /** Stores a comment's images for pull request `number`; returns the Markdown that shows them. */
    async comment(project, number, images) {
      const files = images.map((image) => ({ path: commentImagePath(number, image.sha256), png: image.png }));
      try {
        await store(project, files, 'Images for a comment on #' + number);
      } catch (e) {
        if (e.status === 429) throw e;
        fail('Arrow couldn’t store your images on GitHub, so nothing was posted. Try again, or comment on GitHub.', 503);
      }
      return commentImagesMarkdown(project, files.map((f) => f.path));
    },
  };
}
