// STEP files in the browser (Gavin, Dec 11): any .step URL, read by
// OpenCascade compiled to WebAssembly (occt-import-js). The reader (about
// 2.5 MB gzipped) loads the first time a STEP viewer shows, and each file is
// fetched and turned into meshes once, however many viewers show it.
// Files on GitHub load from raw.githubusercontent.com, which allows it.
import * as THREE from 'three';

type Init = typeof import('occt-import-js').default;
let reader: ReturnType<Init> | null = null;
const occt = () => (reader ??= (async () => {
  const [mod, wasm] = await Promise.all([import('occt-import-js'), import('occt-import-js/dist/occt-import-js.wasm?url')]);
  const init = ((mod as unknown as { default?: Init }).default ?? (mod as unknown as Init));
  return init({ locateFile: () => wasm.default });
})());

/** A GitHub page for a file (github.com/…/blob/…) → its raw download. */
export const rawUrl = (url: string) => url.replace(/^https:\/\/github\.com\/([^/]+\/[^/]+)\/blob\//, 'https://raw.githubusercontent.com/$1/');

/** Still pictures (StepViewer's `still`), per file and theme, so a card drawn again shows at once. */
export const stills = new Map<string, string>();

export interface StepPart { geometry: THREE.BufferGeometry; colour?: THREE.Color }
const files = new Map<string, Promise<StepPart[]>>();

/** The parts of a STEP file as three.js geometry, centred on the origin. */
export function loadStep(src: string): Promise<StepPart[]> {
  const url = rawUrl(src);
  let p = files.get(url);
  if (!p) {
    p = (async () => {
      const [lib, res] = await Promise.all([occt(), fetch(url)]);
      if (!res.ok) throw new Error(`${res.status} for ${url}`);
      const out = lib.ReadStepFile(new Uint8Array(await res.arrayBuffer()), null);
      if (!out.success || !out.meshes.length) throw new Error('No shapes in the STEP file');
      const parts = out.meshes.map((m) => {
        const g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.Float32BufferAttribute(m.attributes.position.array, 3));
        if (m.attributes.normal) g.setAttribute('normal', new THREE.Float32BufferAttribute(m.attributes.normal.array, 3));
        g.setIndex(m.index.array);
        if (!m.attributes.normal) g.computeVertexNormals();
        return { geometry: g, colour: m.color ? new THREE.Color(...m.color) : undefined };
      });
      // Centre the whole file on the origin so every viewer can frame it the same way.
      const box = new THREE.Box3();
      for (const { geometry } of parts) { geometry.computeBoundingBox(); box.union(geometry.boundingBox!); }
      const c = box.getCenter(new THREE.Vector3());
      for (const { geometry } of parts) { geometry.translate(-c.x, -c.y, -c.z); geometry.computeBoundingSphere(); }
      return parts;
    })();
    p.catch(() => files.delete(url)); // a failed load can be tried again
    files.set(url, p);
  }
  return p;
}
