<script setup lang="ts">
// A STEP file anywhere in the superapp (Gavin, Dec 11): give it the file's URL
// (a GitHub page link works) and it draws the part in plain CAD grey with its
// edges. Interactive by default: drag to turn, scroll or pinch to zoom,
// double-click to reset. With `still` it draws one picture and lets go of
// WebGL, for cards and lists, where a page may show many.
import { onBeforeUnmount, onMounted, ref, watch } from 'vue';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { theme } from '../frame/theme';
import { loadStep, rawUrl, stills, type StepPart } from './step';

const props = defineProps<{ src: string; label?: string; still?: boolean }>();

const box = ref<HTMLDivElement>();
const status = ref<'loading' | 'ready' | 'error'>('loading');
const picture = ref('');

const dark = () => theme.value === 'dark' || (theme.value === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
const look = () => (dark()
  ? { body: 0x9ea3ab, edge: 0x1a1b1e, key: 2.4, fill: 0.9, sky: 0xdfe3ea, ground: 0x2a2c31 }
  : { body: 0xc3c7ce, edge: 0x4a4e56, key: 2.2, fill: 0.8, sky: 0xffffff, ground: 0x9aa0a8 });

let renderer: THREE.WebGLRenderer | null = null;
let controls: OrbitControls | null = null;
let ro: ResizeObserver | null = null;
let scene: THREE.Scene, camera: THREE.PerspectiveCamera, body: THREE.MeshStandardMaterial, edge: THREE.LineBasicMaterial;
let hemi: THREE.HemisphereLight, key: THREE.DirectionalLight, fill: THREE.DirectionalLight;
let radius = 1;
let alive = true;

function paint() {
  const l = look();
  body.color.set(l.body); edge.color.set(l.edge);
  hemi.color.set(l.sky); hemi.groundColor.set(l.ground);
  key.intensity = l.key; fill.intensity = l.fill;
}
function frame() {
  // A three-quarter view from above, the way a part is usually shown.
  const d = radius / Math.sin((camera.fov * Math.PI) / 360) * 1.08;
  camera.position.set(1, 0.75, 1.15).normalize().multiplyScalar(d);
  camera.near = d / 100; camera.far = d * 10; camera.updateProjectionMatrix();
  camera.lookAt(0, 0, 0);
  controls?.target.set(0, 0, 0); controls?.update();
}
function size() {
  const el = box.value; if (!el || !renderer) return;
  const w = el.clientWidth, h = el.clientHeight; if (!w || !h) return;
  renderer.setSize(w, h, false); camera.aspect = w / h; camera.updateProjectionMatrix();
}
const draw = () => { if (renderer) renderer.render(scene, camera); };

function build(parts: StepPart[]) {
  scene = new THREE.Scene();
  body = new THREE.MeshStandardMaterial({ metalness: 0.25, roughness: 0.55, polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 1 });
  edge = new THREE.LineBasicMaterial();
  const group = new THREE.Group();
  for (const p of parts) {
    group.add(new THREE.Mesh(p.geometry, body));
    group.add(new THREE.LineSegments(new THREE.EdgesGeometry(p.geometry, 28), edge));
  }
  // CAD files are Z-up; three.js is Y-up.
  group.rotation.x = -Math.PI / 2;
  scene.add(group);
  radius = Math.max(...parts.map((p) => p.geometry.boundingSphere?.radius ?? 1));
  hemi = new THREE.HemisphereLight(); scene.add(hemi);
  key = new THREE.DirectionalLight(0xffffff); key.position.set(2, 3, 1.5); scene.add(key);
  fill = new THREE.DirectionalLight(0xffffff); fill.position.set(-2, 1, -2); scene.add(fill);
  camera = new THREE.PerspectiveCamera(30, 1, 0.1, 1000);
  paint();
}

async function start() {
  status.value = 'loading';
  const cacheKey = `${props.src}|${dark() ? 'd' : 'l'}`;
  if (props.still && stills.has(cacheKey)) { picture.value = stills.get(cacheKey)!; status.value = 'ready'; return; }
  try {
    const parts = await loadStep(props.src);
    if (!alive || !box.value) return;
    build(parts);
    renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: !!props.still });
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    if (!props.still) {
      box.value.appendChild(renderer.domElement);
      controls = new OrbitControls(camera, renderer.domElement);
      controls.enableDamping = true; controls.enablePan = false;
      controls.addEventListener('change', draw);
      renderer.domElement.addEventListener('dblclick', () => { frame(); draw(); });
      ro = new ResizeObserver(() => { size(); draw(); }); ro.observe(box.value);
      const loop = () => { if (!controls) return; controls.update(); requestAnimationFrame(loop); };
      requestAnimationFrame(loop);
    }
    size(); frame(); draw();
    if (props.still) {
      picture.value = renderer.domElement.toDataURL('image/png');
      stills.set(cacheKey, picture.value);
      renderer.dispose(); renderer.forceContextLoss(); renderer = null;
    }
    status.value = 'ready';
  } catch (e) {
    console.warn('STEP file failed to load', e);
    if (alive) status.value = 'error';
  }
}

onMounted(start);
watch(theme, () => { if (props.still) { picture.value = ''; void start(); } else if (body) { paint(); draw(); } });
watch(() => props.src, () => { stop(); alive = true; void start(); });

function stop() {
  alive = false;
  ro?.disconnect(); ro = null;
  controls?.dispose(); controls = null;
  if (renderer) { renderer.domElement.remove(); renderer.dispose(); renderer = null; }
}
onBeforeUnmount(stop);
</script>

<template>
  <div ref="box" class="step" :class="{ still }" role="img" :aria-label="label ? `${label}, 3D model` : '3D model'" data-step-viewer>
    <img v-if="still && picture" :src="picture" alt="" />
    <p v-if="status === 'loading'" class="note">{{ still ? '' : 'Loading the model…' }}</p>
    <p v-else-if="status === 'error'" class="note">
      The model didn't load.<template v-if="!still"> <a :href="rawUrl(src)" target="_blank" rel="noopener">Download the STEP file</a></template>
    </p>
    <p v-else-if="!still" class="hint">Drag to turn · scroll to zoom · double-click to reset</p>
  </div>
</template>

<style scoped>
.step { position: relative; width: 100%; height: 100%; min-height: 120px; overflow: hidden; }
.step :deep(canvas) { display: block; width: 100%; height: 100%; cursor: grab; touch-action: none; }
.step :deep(canvas:active) { cursor: grabbing; }
.step.still { min-height: 0; }
.step img { display: block; width: 100%; height: 100%; object-fit: contain; }
.note { position: absolute; inset: 0; display: grid; place-items: center; margin: 0; padding: 12px; color: var(--fg-muted); font-size: var(--text-sm); text-align: center; }
.note a { color: var(--link); }
.hint { position: absolute; right: 10px; bottom: 8px; margin: 0; color: var(--fg-faint); font-size: var(--text-xs); pointer-events: none; }
</style>
