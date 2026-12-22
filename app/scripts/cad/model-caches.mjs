// Model caches (decision d-2ee9b): a published design saved again by the pinned SolidCraft web build
// with its model cache, so the editor opens it without rebuilding the geometry. model-caches.json
// (next to this file) lists them; make-caches.mjs makes and verifies them; the daily upgrade makes
// them again for each new release and its pin PR carries the new list. README.md, "Model caches".
//
// A cache fits only the web build that wrote it: `engine` is the SHA-256 of that build's
// WebAssembly file (its build.json). The editor uses a cache only when its own engine has that
// digest; anything else opens exactly as before. Each cache is keyed by the SHA-256 of what it
// stands for: the airframe's plain file (releases.ts airframeCache) or a native section's design
// JSON (details-*.json src). The host names those hashes, never a URL. No Node imports: the app
// reads this too.

// The public bucket's object limit (sa-cad-pt15-public-v1, 32 MiB once raised for these; SolidCraft
// itself opens designs up to 256 MiB). A cache over it can't be published, so it isn't listed.
export const MAX_CACHE_BYTES = 32 * 1024 * 1024;
const SHA256 = /^[0-9a-f]{64}$/;
// What a cache can stand for: the three-section airframe or one native section (releases.ts).
export const CACHE_SECTIONS = ['airframe', 'propulsion', 'power', 'avionics', 'sensors', 'harness', 'fasteners'];

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const exactly = (value, keys) => isObject(value) && Object.keys(value).sort().join() === [...keys].sort().join();

// Everything wrong with a parsed model-caches.json, against the SolidCraft pin it must match.
export function cacheProblems(list, pin) {
  if (!exactly(list, ['solidcraft', 'image', 'engine', 'caches'])) return ['model-caches.json needs exactly these keys: solidcraft, image, engine, caches'];
  const problems = [];
  if (pin && (list.solidcraft !== pin.version || list.image !== pin.web.digest))
    problems.push(`model-caches.json is for SolidCraft ${list.solidcraft} (${String(list.image).slice(0, 19)}…), the pin is ${pin.version} (${pin.web.digest.slice(0, 19)}…): make the caches again (make-caches.mjs) or empty the list`);
  if (!SHA256.test(list.engine ?? '') && !(list.engine === '' && isObject(list.caches) && !Object.keys(list.caches).length))
    problems.push('engine must be the 64-hex SHA-256 of the web build\'s .wasm (empty only with no caches)');
  if (!isObject(list.caches)) return [...problems, 'caches must be an object keyed by source SHA-256'];
  const seen = new Set();
  for (const [source, entry] of Object.entries(list.caches)) {
    const at = `caches.${source.slice(0, 12)}`;
    if (!SHA256.test(source)) problems.push(`${at}: the key must be a source SHA-256`);
    if (!exactly(entry, ['section', 'cache', 'bytes', 'bodies'])) { problems.push(`${at} needs exactly: section, cache, bytes, bodies`); continue; }
    if (!CACHE_SECTIONS.includes(entry.section)) problems.push(`${at}: unknown section ${JSON.stringify(entry.section)}`);
    if (!SHA256.test(entry.cache ?? '') || entry.cache === source) problems.push(`${at}: cache must be the cached file's own SHA-256`);
    if (seen.has(entry.cache)) problems.push(`${at}: two sources name the same cache`);
    seen.add(entry.cache);
    if (!Number.isSafeInteger(entry.bytes) || entry.bytes < 1024 || entry.bytes > MAX_CACHE_BYTES) problems.push(`${at}: bytes out of range`);
    if (!Number.isSafeInteger(entry.bodies) || entry.bodies < 1 || entry.bodies > 100000) problems.push(`${at}: bodies out of range`);
  }
  return problems;
}

// The cache for exactly this section and source, or undefined.
export function cacheFor(list, section, source) {
  const entry = typeof source === 'string' && isObject(list?.caches) && Object.hasOwn(list.caches, source) ? list.caches[source] : undefined;
  return entry && entry.section === section ? entry : undefined;
}

// The one line of bridge.html that repeats the list (solidcraft-pin.mjs keeps it in step): only
// what the editor needs, the engine and each cache's object, size and body count.
export function bridgeLine(list) {
  const caches = Object.fromEntries(Object.entries(list.caches).sort(([a], [b]) => a < b ? -1 : 1)
    .map(([source, { section, cache, bytes, bodies }]) => [source, { section, cache, bytes, bodies }]));
  return `const modelCaches=${JSON.stringify({ engine: list.engine, caches })};`;
}
