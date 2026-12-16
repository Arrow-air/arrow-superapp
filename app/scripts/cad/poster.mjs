// Make the still picture the Caribou assembly view shows while its 3D loads.
// It renders the published display meshes with the app's own viewer
// (CompareScene) in Chrome, so the picture matches the 3D view's first frame.
//
//   node scripts/cad/poster.mjs <project-caribou commit> <section> [<section>...]
//   node scripts/cad/poster.mjs 5aae00fa475d7b2e2c7d84f488fa0921228ce56c frame mounts-and-guides
//
// Writes src/modules/cad/posters/caribou-pt15-<bodies>.webp and prints the entry
// for src/modules/cad/posters.ts. Needs Chrome and access to GitHub and Arrow's
// public CAD storage; no accounts. A revision without published display meshes
// fails here instead of producing a picture.
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright-core';
import { build } from 'vite';

const WIDTH = 1000;   // pixels; the height follows the model's shape
const QUALITY = 0.8;  // WebP quality; keep the file under about 80 KB

const app = fileURLToPath(new URL('../../', import.meta.url));
const cad = join(app, 'src/modules/cad');
const [commit, ...names] = process.argv.slice(2);
if (!/^[0-9a-f]{40}$/.test(commit || '') || !names.length) {
  console.error('Usage: node scripts/cad/poster.mjs <project-caribou commit> <section> [<section>...]');
  process.exit(1);
}

// The section sources exactly as Git has them at this commit.
const docs = {}, sources = {};
for (const name of names) {
  if (!/^[a-z0-9-]+$/.test(name)) throw Error('Invalid section name: ' + name);
  const url = 'https://raw.githubusercontent.com/Arrow-air/project-caribou/' + commit +
    '/pt1.5/cad/solidcraft/' + name + '.json';
  const res = await fetch(url, { redirect: 'error' });
  if (!res.ok) throw Error(name + ': HTTP ' + res.status);
  docs[name] = await res.text();
  sources[name] = createHash('sha256').update(docs[name]).digest('hex');
}

// Bundle the real viewer and display loader for the page.
const dir = mkdtempSync(join(tmpdir(), 'arrow-poster-'));
const entry = join(dir, 'entry.js');
writeFileSync(entry, [
  'export { CompareScene } from ' + JSON.stringify(join(cad, 'CompareScene.ts')) + ';',
  'export { quickMesh } from ' + JSON.stringify(join(cad, 'QuickMesh.ts')) + ';',
  'export { sections } from ' + JSON.stringify(join(cad, 'assembly.ts')) + ';',
].join('\n'));
let bundle;
try {
  const out = await build({
    configFile: false, logLevel: 'error', root: app,
    build: { write: false, minify: false, lib: { entry, formats: ['es'], fileName: 'viewer' } },
  });
  bundle = (Array.isArray(out) ? out[0] : out).output[0].code;
} finally {
  rmSync(dir, { recursive: true });
}

const browser = await chromium.launch({ channel: 'chrome', args: ['--enable-unsafe-swiftshader'] });
let result;
try {
  const page = await browser.newPage({ deviceScaleFactor: 1 });
  const origin = 'https://poster.invalid';
  await page.route(origin + '/**', route => {
    const path = new URL(route.request().url()).pathname;
    if (path === '/viewer.js') return route.fulfill({ contentType: 'text/javascript', body: bundle });
    return route.fulfill({ contentType: 'text/html', body: '<!doctype html><meta charset="utf-8"><body style="margin:0">' });
  });
  await page.goto(origin + '/');
  result = await page.evaluate(async ({ docs, width, quality }) => {
    const { CompareScene, quickMesh, sections } = await import('/viewer.js');
    const host = document.createElement('div');
    host.style.cssText = 'position:fixed;left:0;top:0;width:' + width + 'px;height:' + width + 'px';
    document.body.append(host);
    const scene = new CompareScene(host);
    let bodies = 0;
    // Same order and colours as the assembly view.
    for (const section of sections) {
      if (!(section.key in docs)) continue;
      const model = await quickMesh(docs[section.key], new AbortController().signal, section.key);
      if (!model) throw Error(section.key + ': no published display mesh for this revision');
      scene.setLayer(section.key, model, section.color);
      bodies += model.bodies.filter(b => b.visible && b.positions).length;
    }
    scene.fit();
    // fit() frames the model's projected box with the viewer's own margin. Give the
    // picture that box's shape, so object-fit: contain matches the 3D view at any size.
    host.style.height = Math.round(width * scene.span.y / scene.span.x) + 'px';
    await new Promise(done => setTimeout(done, 300));
    // The drawing buffer is not preserved, so draw and read it in the same task.
    scene.renderer.render(scene.scene, scene.camera);
    const data = scene.canvas.toDataURL('image/webp', quality);
    return { data, bodies, width: scene.canvas.width, height: scene.canvas.height };
  }, { docs, width: WIDTH, quality: QUALITY });
} finally {
  await browser.close();
}

if (!result.data.startsWith('data:image/webp;base64,')) throw Error('This Chrome did not encode WebP.');
const bytes = Buffer.from(result.data.slice(result.data.indexOf(',') + 1), 'base64');
const name = 'caribou-pt15-' + result.bodies + '.webp';
mkdirSync(join(cad, 'posters'), { recursive: true });
writeFileSync(join(cad, 'posters', name), bytes);
const digest = createHash('sha256').update(bytes).digest('hex');
console.log('Wrote src/modules/cad/posters/' + name + ': ' + result.width + ' x ' + result.height + ', ' +
  bytes.length + ' bytes' + (bytes.length > 80000 ? ' (over 80 KB: lower QUALITY or WIDTH)' : ''));
console.log('Entry for posters.ts:\n' + [
  '  {',
  '    sources: {',
  ...names.map(n => '      ' + (/^[a-z]+$/.test(n) ? n : "'" + n + "'") + ": '" + sources[n] + "',"),
  '    },',
  '    bodies: ' + result.bodies + ',',
  "    url: new URL('./posters/" + name + "', import.meta.url).href,",
  "    digest: '" + digest + "',",
  '  },',
].join('\n'));
