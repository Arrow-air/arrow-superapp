// Keeps the files that repeat the SolidCraft pin in step with scripts/cad/solidcraft.json.
//
//   node scripts/cad/solidcraft-pin.mjs --check   validate the pin; exit 1 with a diff if a file is stale
//   node scripts/cad/solidcraft-pin.mjs --write   rewrite those lines from the pin
//
// To move Arrow to another SolidCraft release, edit solidcraft.json, then run --write.
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';
import { bridgeLine, cacheProblems } from './model-caches.mjs';

const APP = new URL('../../', import.meta.url); // the app/ folder; paths below are relative to it

// Each derived file holds exactly one line that repeats the pin (or, for the model caches, the
// list made for it: model-caches.json).
export const DERIVED = [
  {
    file: 'scripts/cad/stage/Editor.Dockerfile',
    line: /^FROM \S+ AS editor$/gm,
    expected: (pin) => `FROM ${pin.web.image}:${pin.version}@${pin.web.digest} AS editor`,
  },
  {
    file: 'cad-editor/bridge.html',
    line: /^const solidcraft=\{.*\};$/gm,
    expected: (pin) => `const solidcraft={version:'${pin.version}',format:${pin.format}};`,
  },
  {
    file: 'cad-editor/bridge.html',
    line: /^const modelCaches=\{.*\};$/gm,
    expected: (_pin, caches) => bridgeLine(caches),
  },
];

// Stale derived lines as [{file, actual, expected, problem?}], given a reader for app-relative paths.
export function staleFiles(pin, read, caches = readCaches(read)) {
  const stale = [];
  const list = cachesFor(pin, caches);
  if (caches === undefined) {
    stale.push({ file: CACHES, actual: null, expected: '', problem: 'missing or not JSON' });
  } else if (list !== caches) {
    stale.push({ file: CACHES, actual: `model caches for SolidCraft ${caches?.solidcraft}`, expected: `none yet for ${pin.version} (make-caches.mjs makes them)` });
  } else {
    for (const problem of cacheProblems(caches, pin)) stale.push({ file: CACHES, actual: null, expected: '', problem });
  }
  for (const derived of DERIVED) {
    const expected = derived.expected(pin, list);
    const lines = read(derived.file).match(derived.line) ?? [];
    if (lines.length !== 1) {
      stale.push({ file: derived.file, actual: null, expected, problem: `expected one line matching ${derived.line.source}, found ${lines.length}` });
    } else if (lines[0] !== expected) {
      stale.push({ file: derived.file, actual: lines[0], expected });
    }
  }
  return stale;
}

// The file's text with its derived line replaced by the pin's.
export function rewrite(text, derived, pin, caches) {
  const lines = text.match(derived.line) ?? [];
  if (lines.length !== 1) throw new Error(`${derived.file}: expected one line matching ${derived.line.source}, found ${lines.length}`);
  return text.replace(derived.line, () => derived.expected(pin, caches));
}

const CACHES = 'scripts/cad/model-caches.json';
export function readCaches(read) {
  try { return JSON.parse(read(CACHES)); } catch { return undefined; }
}
// The list to use with this pin: the one in the checkout when it was made for this release, otherwise
// an empty one (a cache fits only the build that wrote it, so a new pin starts without caches).
export function cachesFor(pin, caches) {
  if (caches?.solidcraft === pin.version && caches?.image === pin.web.digest) return caches;
  return { solidcraft: pin.version, image: pin.web.digest, engine: '', caches: {} };
}

const readApp = (file) => readFileSync(new URL(file, APP), 'utf8');

async function main(args) {
  const mode = args.length === 1 ? args[0] : '';
  if (!['--check', '--write'].includes(mode)) {
    console.error('usage: node scripts/cad/solidcraft-pin.mjs --check | --write');
    return 2;
  }
  let pin;
  try {
    ({ pin } = await import('./solidcraft.mjs')); // throws with every schema problem
  } catch (error) {
    console.error(`SolidCraft pin: ${error.message}`);
    return 1;
  }
  const stale = staleFiles(pin, readApp);
  if (mode === '--write') {
    const broken = stale.filter((s) => s.problem);
    for (const { file, problem } of broken) console.error(`${file}: ${problem}; fix it by hand.`);
    if (broken.length) return 1;
    const current = readCaches(readApp);
    const caches = cachesFor(pin, current);
    if (caches !== current) {
      writeFileSync(new URL(CACHES, APP), JSON.stringify(caches, null, 2) + '\n');
      console.log(`updated ${CACHES}: no model caches for ${pin.version} yet (node scripts/cad/make-caches.mjs makes them)`);
    }
    for (const derived of DERIVED) {
      const text = readApp(derived.file);
      const next = rewrite(text, derived, pin, caches);
      if (next !== text) { writeFileSync(new URL(derived.file, APP), next); console.log(`updated ${derived.file}`); }
    }
    console.log(`SolidCraft ${pin.version} (format ${pin.format}): ${DERIVED.length} derived files match the pin.`);
    return 0;
  }
  if (!stale.length) {
    console.log(`SolidCraft ${pin.version} (format ${pin.format}): the pin is valid and ${DERIVED.length} derived files match it.`);
    return 0;
  }
  for (const { file, actual, expected, problem } of stale) {
    console.error(`${file} does not match scripts/cad/solidcraft.json${problem ? ` (${problem})` : ''}:`);
    if (actual !== null) console.error(`- ${actual}`);
    console.error(`+ ${expected}`);
  }
  console.error('Run: node scripts/cad/solidcraft-pin.mjs --write');
  return 1;
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  process.exitCode = await main(process.argv.slice(2));
}
