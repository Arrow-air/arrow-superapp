// Pictures of a change for reviewers: Before, After and Overlay of the changed bodies, rendered
// once from the comparison meshes the page already has (CompareLoader), the same camera for all
// three. They show at the top of a draft and go into the pull request's description
// (scripts/cad/publishing.mjs), so a reviewer gets a first look before anything needs SolidCraft.
//
// Two views. Iso: SolidCraft's home view, framed on the changed, added and removed bodies plus a
// margin (where on the part). Facing the change: a closer look at the surface found in only one
// revision, from the direction that sees most of it, tilted a little for depth. A change to a
// linked part (one definition placed several times, LinkedParts.ts) frames one placement and says
// "1 of N". Only the framed bodies are solid; everything else is faint, so nothing hides them.
// Display meshes only: not a drawing, a measurement or a manufacturing check.
import * as THREE from 'three';
import type { BodyMesh, ModelMeshes } from './CompareLoader';
import { COLORS } from './CompareScene';
import { isLinked, locate, readSection, type Definition } from './LinkedParts';
import { partLabel } from './GitSummary';
import { stateLabel, viewLabel, type PictureState, type PictureView } from '../../../scripts/cad/review-pictures.mjs';

export type { PictureState, PictureView };
export interface Picture { view: PictureView; state: PictureState; blob: Blob; url: string; width: number; height: number }
export interface PictureSet {
  pictures: Picture[];
  /** A linked part whose placements all changed: one placement is framed. */
  linked: { part: string; of: number } | null;
  counts: { changed: number; added: number; removed: number };
}

const SIZE = { width: 800, height: 560 };
// The server stores pictures up to 450 KB (review-images.mjs); a smaller frame if one is larger.
const MAX_BYTES = 400 * 1024;
const BACKGROUND = 0x262b34;
const ISO = new THREE.Vector3(1, -1, 1).normalize();
const STATES: PictureState[] = ['before', 'after', 'overlay'];

type Shape = BodyMesh & { positions: Float32Array; index: Uint16Array | Uint32Array };
const drawable = (m: ModelMeshes) =>
  new Map(m.bodies.filter((b): b is Shape => b.visible && !!b.positions && !!b.index).map(b => [b.name, b]));
function same(a: Shape, b: Shape) {
  if (a.positions.length !== b.positions.length || a.index.length !== b.index.length) return false;
  for (let i = 0; i < a.positions.length; i++) if (a.positions[i] !== b.positions[i]) return false;
  for (let i = 0; i < a.index.length; i++) if (a.index[i] !== b.index[i]) return false;
  return true;
}

// Several placements of one linked definition changed: keep one (the one with the plain body name,
// as SolidCraft shows it, else the first) and say how many there are.
function onePlacement(names: string[], afterText: string, shown: string[]) {
  const section = readSection(afterText);
  if (!section) return { names, linked: null };
  const keep: string[] = [], groups = new Map<Definition, Map<string, string[]>>();
  for (const name of names) {
    const hit = locate(section, name, shown);
    if (!hit || !isLinked(hit.definition)) { keep.push(name); continue; }
    const places = groups.get(hit.definition) ?? new Map<string, string[]>();
    places.set(hit.placement.label, [...(places.get(hit.placement.label) ?? []), name]);
    groups.set(hit.definition, places);
  }
  let linked: PictureSet['linked'] = null;
  for (const [definition, places] of groups) {
    const all = [...places.values()];
    if (all.length < 2) { keep.push(...all.flat()); continue; }
    keep.push(...(all.find(list => list.some(n => definition.bodies.includes(n))) ?? all[0]));
    if (!linked || definition.placements.length > linked.of) linked = { part: partLabel(definition), of: definition.placements.length };
  }
  return { names: keep, linked };
}

// Each triangle as text, independent of its vertex order, to find surface only one revision has.
function triangles(b: Shape) {
  const keys = new Set<string>(), p = b.positions, ix = b.index;
  const at = (i: number) => Math.round(p[i * 3] * 1000) + ',' + Math.round(p[i * 3 + 1] * 1000) + ',' + Math.round(p[i * 3 + 2] * 1000);
  for (let t = 0; t < ix.length; t += 3) keys.add([at(ix[t]), at(ix[t + 1]), at(ix[t + 2])].sort().join(';'));
  return keys;
}
// The 26 directions of a cube's faces, edges and corners, without the iso view's neighbours.
const CANDIDATES = (() => {
  const out: THREE.Vector3[] = [];
  for (const x of [-1, 0, 1]) for (const y of [-1, 0, 1]) for (const z of [-1, 0, 1]) {
    if (!x && !y && !z) continue;
    const d = new THREE.Vector3(x, y, z).normalize();
    if (d.dot(ISO) < 0.8) out.push(d);
  }
  return out;
})();
// Where the surface found in only one revision is (its bounds), and the direction that sees most of
// it (area times how squarely it faces the camera). A face-on direction is tilted 25° towards the
// iso view for depth.
function facingChange(focus: string[], before: Map<string, Shape>, after: Map<string, Shape>) {
  const score = new Float64Array(CANDIDATES.length);
  const region = new THREE.Box3();
  const a = new THREE.Vector3(), b = new THREE.Vector3(), c = new THREE.Vector3(), n = new THREE.Vector3();
  function add(shape: Shape, other: Set<string>) {
    const p = shape.positions, ix = shape.index;
    const key = (i: number) => Math.round(p[i * 3] * 1000) + ',' + Math.round(p[i * 3 + 1] * 1000) + ',' + Math.round(p[i * 3 + 2] * 1000);
    for (let t = 0; t < ix.length; t += 3) {
      if (other.has([key(ix[t]), key(ix[t + 1]), key(ix[t + 2])].sort().join(';'))) continue;
      a.fromArray(p, ix[t] * 3); b.fromArray(p, ix[t + 1] * 3); c.fromArray(p, ix[t + 2] * 3);
      region.expandByPoint(a).expandByPoint(b).expandByPoint(c);
      n.subVectors(b, a).cross(c.sub(a));
      for (let k = 0; k < CANDIDATES.length; k++) score[k] += Math.max(0, n.dot(CANDIDATES[k]));
    }
  }
  for (const name of focus) {
    const x = before.get(name), y = after.get(name);
    if (y) add(y, x ? triangles(x) : new Set());
    if (x) add(x, y ? triangles(y) : new Set());
  }
  let best = -1;
  for (let k = 0; k < score.length; k++) if (score[k] > 0 && (best < 0 || score[k] > score[best])) best = k;
  if (best < 0 || region.isEmpty()) return null;
  const d = CANDIDATES[best].clone();
  const axes = Math.abs(Math.sign(d.x)) + Math.abs(Math.sign(d.y)) + Math.abs(Math.sign(d.z));
  if (axes === 1) {
    const towards = ISO.clone().addScaledVector(d, -ISO.dot(d)).normalize();
    d.multiplyScalar(Math.cos(Math.PI * 25 / 180)).addScaledVector(towards, Math.sin(Math.PI * 25 / 180)).normalize();
  }
  return { direction: d, region };
}

function boundsOf(names: string[], ...models: Map<string, Shape>[]) {
  const box = new THREE.Box3(), part = new THREE.Box3();
  for (const name of names) for (const m of models) {
    const shape = m.get(name);
    if (shape) box.union(part.setFromArray(shape.positions));
  }
  return box;
}

// A text label in the corner, and for the overlay what the colours mean.
async function finish(source: HTMLCanvasElement, label: string, legend: [number, string][]) {
  const canvas = document.createElement('canvas');
  canvas.width = source.width;
  canvas.height = source.height;
  const g = canvas.getContext('2d')!;
  g.drawImage(source, 0, 0);
  const pill = (x: number, y: number, w: number, h: number) => {
    g.fillStyle = 'rgba(20, 23, 29, 0.78)';
    g.beginPath();
    g.roundRect(x, y, w, h, 7);
    g.fill();
  };
  g.font = '600 16px system-ui, -apple-system, "Segoe UI", sans-serif';
  g.textBaseline = 'middle';
  pill(12, 12, g.measureText(label).width + 24, 32);
  g.fillStyle = '#e6e9ef';
  g.fillText(label, 24, 28);
  if (legend.length) {
    g.font = '13px system-ui, -apple-system, "Segoe UI", sans-serif';
    const widths = legend.map(([, text]) => g.measureText(text).width + 30);
    pill(12, canvas.height - 40, widths.reduce((s, w) => s + w, 0) + 10, 28);
    let x = 22;
    legend.forEach(([color, text], i) => {
      g.fillStyle = '#' + color.toString(16).padStart(6, '0');
      g.fillRect(x, canvas.height - 31, 11, 11);
      g.fillStyle = '#dde2ea';
      g.fillText(text, x + 17, canvas.height - 25.5);
      x += widths[i];
    });
  }
  const blob = await new Promise<Blob | null>(resolve => canvas.toBlob(resolve, 'image/png'));
  if (!blob) throw Error('This browser could not save the pictures.');
  return blob;
}

/**
 * Before, After and Overlay pictures of what changed between two revisions' display meshes, for the
 * iso view and the view facing the change. Null when no drawn body differs. A smaller frame when a
 * picture would be over the size the server stores.
 */
export async function renderPictures(beforeModel: ModelMeshes, afterModel: ModelMeshes, afterText: string): Promise<PictureSet | null> {
  for (let scale = 1; ; scale *= 0.8) {
    const made = await draw(beforeModel, afterModel, afterText, scale);
    if (!made || scale < 0.6 || made.pictures.every(p => p.blob.size <= MAX_BYTES)) {
      for (const p of made?.pictures ?? []) p.url = URL.createObjectURL(p.blob);
      return made;
    }
  }
}

async function draw(beforeModel: ModelMeshes, afterModel: ModelMeshes, afterText: string, scale: number): Promise<PictureSet | null> {
  const before = drawable(beforeModel), after = drawable(afterModel);
  const changed: string[] = [], added: string[] = [], removed: string[] = [];
  for (const [name, shape] of after) {
    const old = before.get(name);
    if (!old) added.push(name);
    else if (!same(old, shape)) changed.push(name);
  }
  for (const name of before.keys()) if (!after.has(name)) removed.push(name);
  if (!changed.length && !added.length && !removed.length) return null;
  const reduced = onePlacement([...changed, ...added], afterText, [...after.keys()]);
  const focus = [...reduced.names, ...removed];
  // Solid in the pictures: the framed bodies. Other placements of a linked part are faint like the rest.
  const subject = new Set(focus);
  const box = boundsOf(focus, before, after);
  const scene = boundsOf([...new Set([...before.keys(), ...after.keys()])], before, after);
  if (box.isEmpty() || scene.isEmpty()) return null;

  const width = Math.round(SIZE.width * scale), height = Math.round(SIZE.height * scale);
  const renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true });
  const disposables: { dispose(): void }[] = [];
  try {
    renderer.setPixelRatio(1);
    renderer.setSize(width, height, false);
    renderer.setClearColor(BACKGROUND, 1);
    const world = new THREE.Scene(), camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 1);
    // As in the 3D comparison: light from above and behind the viewer, so shading follows the view.
    const sun = new THREE.DirectionalLight(0xffffff, 2.1), sky = new THREE.HemisphereLight(0xeef2ff, 0x404650, 1.7);
    sun.position.set(0.6, 0.9, 1.6);
    sun.target.position.set(0, 0, -1);
    sky.position.set(0, 0, 1);
    camera.add(sun, sun.target);
    world.add(camera, sky);
    const material = (color: number, opacity = 1) => {
      const m = new THREE.MeshLambertMaterial({ color, flatShading: true, side: THREE.DoubleSide });
      if (opacity < 1) Object.assign(m, { transparent: true, opacity, depthWrite: false });
      disposables.push(m);
      return m;
    };
    const geometries = new Map<Shape, THREE.BufferGeometry>();
    const geometry = (shape: Shape) => {
      let g = geometries.get(shape);
      if (!g) {
        g = new THREE.BufferGeometry();
        g.setAttribute('position', new THREE.BufferAttribute(shape.positions, 3));
        g.setIndex(new THREE.BufferAttribute(shape.index, 1));
        disposables.push(g);
        geometries.set(shape, g);
      }
      return g;
    };
    const edgeMaterial = new THREE.LineBasicMaterial({ color: 0x14171d, transparent: true, opacity: 0.55 });
    disposables.push(edgeMaterial);
    const put = (group: THREE.Group, shape: Shape, m: THREE.Material, order = 0, edges = false) => {
      const mesh = new THREE.Mesh(geometry(shape), m);
      mesh.renderOrder = order;
      group.add(mesh);
      if (edges) {
        const lines = new THREE.EdgesGeometry(geometry(shape), 25);
        disposables.push(lines);
        group.add(new THREE.LineSegments(lines, edgeMaterial));
      }
    };
    // Before and After: the changed bodies solid with their edges, everything else faint.
    const plain = material(COLORS.body), faint = material(COLORS.ghost, 0.22);
    const groups = { before: new THREE.Group(), after: new THREE.Group(), overlay: new THREE.Group() };
    for (const [side, shapes] of [['before', before], ['after', after]] as const)
      for (const [name, shape] of shapes) put(groups[side], shape, subject.has(name) ? plain : faint, subject.has(name) ? 0 : 2, subject.has(name));
    // Overlay, as the 3D comparison draws it: the new shape over the old one in red.
    const ghost = material(COLORS.ghost, 0.2), green = material(COLORS.added), red = material(COLORS.removed, 0.55);
    const orange = material(COLORS.changed), old = material(COLORS.removed, 0.4);
    Object.assign(old, { polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 3 });
    for (const [name, shape] of after) {
      const prior = before.get(name);
      if (!subject.has(name)) put(groups.overlay, shape, ghost, 2);
      else if (!prior) put(groups.overlay, shape, green);
      else { put(groups.overlay, shape, orange); put(groups.overlay, prior, old, 1); }
    }
    for (const name of removed) put(groups.overlay, before.get(name)!, red, 1);
    for (const g of Object.values(groups)) world.add(g);
    const legend: [number, string][] = [];
    if (reduced.names.some(n => before.has(n))) legend.push([COLORS.changed, 'new shape'], [COLORS.removed, 'old shape']);
    if (reduced.names.some(n => !before.has(n))) legend.push([COLORS.added, 'added']);
    if (removed.length && !legend.some(([c]) => c === COLORS.removed)) legend.push([COLORS.removed, 'removed']);
    legend.push([COLORS.ghost, 'other parts']);

    const radius = Math.max(scene.getSize(new THREE.Vector3()).length() / 2, 1);
    const body = box.getSize(new THREE.Vector3()).length();
    // Iso frames the changed bodies; facing frames the changed surface, but never tighter than a
    // quarter of the bodies, so the close-up still shows where it is.
    const views: [PictureView, THREE.Vector3, THREE.Box3][] = [['iso', ISO, box]];
    const facing = facingChange(focus, before, after);
    if (facing) {
      const region = facing.region.clone(), centre = region.getCenter(new THREE.Vector3());
      const least = new THREE.Vector3().setScalar(body * 0.125);
      region.union(new THREE.Box3(centre.clone().sub(least), centre.clone().add(least))).intersect(box.clone().expandByScalar(body * 0.05));
      views.push(['facing', facing.direction, region.isEmpty() ? box : region]);
    }
    const pictures: Picture[] = [];
    const corner = new THREE.Vector3();
    for (const [view, direction, frame] of views) {
      const center = frame.getCenter(new THREE.Vector3()), size = frame.getSize(new THREE.Vector3());
      camera.up.set(0, 0, 1);
      if (Math.abs(direction.z) > 0.98) camera.up.set(0, 1, 0);
      camera.position.copy(center).addScaledVector(direction, radius * 4);
      camera.lookAt(center);
      camera.updateMatrixWorld();
      // Frame the box as seen from here, with a margin.
      let sx = 0, sy = 0;
      for (let i = 0; i < 8; i++) {
        corner.set(i & 1 ? frame.max.x : frame.min.x, i & 2 ? frame.max.y : frame.min.y, i & 4 ? frame.max.z : frame.min.z)
          .applyMatrix4(camera.matrixWorldInverse);
        sx = Math.max(sx, Math.abs(corner.x));
        sy = Math.max(sy, Math.abs(corner.y));
      }
      const aspect = width / height;
      const half = Math.max(sy, sx / aspect, size.length() * 0.06, 2) * 1.3;
      Object.assign(camera, { left: -half * aspect, right: half * aspect, top: half, bottom: -half, near: radius * 0.5, far: radius * 8, zoom: 1 });
      camera.updateProjectionMatrix();
      for (const state of STATES) {
        for (const [key, g] of Object.entries(groups)) g.visible = key === state;
        renderer.render(world, camera);
        const blob = await finish(renderer.domElement, stateLabel(state) + ' · ' + viewLabel(view), state === 'overlay' ? legend : []);
        pictures.push({ view, state, blob, url: '', width, height });
      }
    }
    return { pictures, linked: reduced.linked, counts: { changed: changed.length, added: added.length, removed: removed.length } };
  } finally {
    for (const d of disposables) d.dispose();
    renderer.dispose();
    renderer.forceContextLoss();
  }
}

/** Frees a set's object URLs. */
export function releasePictures(set: PictureSet | null | undefined) {
  for (const p of set?.pictures ?? []) if (p.url) URL.revokeObjectURL(p.url);
}

/** A picture as base64, as the publisher accepts it. */
export async function base64(blob: Blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let text = '';
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
}
