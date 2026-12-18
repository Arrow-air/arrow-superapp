// One scene, one camera: Before, After and Overlay are groups that switch visibility,
// so a toggle never reloads anything or moves the view.
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import type { BodyMesh, ModelMeshes } from './CompareLoader';
import type { OverviewBatch } from './OverviewMesh';

export type CompareMode = 'before' | 'after' | 'overlay';
export type Side = 'before' | 'after';
export interface Diff { unchanged: number; added: number; removed: number; changed: number }
export const FINE = 0.05;
export const COLORS = { body: 0xc3cad4, ghost: 0x8a94a3, added: 0x30c27a, removed: 0xf0525a, changed: 0xf5a524 };

function same(a: BodyMesh, b: BodyMesh) {
  const p = a.positions!, q = b.positions!, i = a.index!, j = b.index!;
  if (p.length !== q.length || i.length !== j.length) return false;
  for (let k = 0; k < p.length; k++) if (p[k] !== q[k]) return false;
  for (let k = 0; k < i.length; k++) if (i[k] !== j[k]) return false;
  return true;
}

export class CompareScene {
  readonly canvas: HTMLCanvasElement;
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 1e6);
  private controls: OrbitControls;
  private groups = { before: new THREE.Group(), after: new THREE.Group(), overlay: new THREE.Group() };
  private models: Partial<Record<Side, ModelMeshes>> = {};
  private geometry = new Map<BodyMesh, THREE.BufferGeometry>();
  private materials: THREE.Material[] = [];
  private resizer: ResizeObserver;
  private mode: CompareMode = 'after';
  private span = { x: 1, y: 1 };
  private fitted = false;
  private frame = 0;
  diff?: Diff;

  constructor(private host: HTMLElement) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: false });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setClearColor(0x262b34, 1);
    this.canvas = this.renderer.domElement;
    host.append(this.canvas);
    this.camera.up.set(0, 0, 1);
    // Light from just above and behind the viewer, so shading follows the orbit.
    const sun = new THREE.DirectionalLight(0xffffff, 2.1), sky = new THREE.HemisphereLight(0xeef2ff, 0x404650, 1.7);
    sun.position.set(0.6, 0.9, 1.6);
    sun.target.position.set(0, 0, -1);
    sky.position.set(0, 0, 1);
    this.camera.add(sun, sun.target);
    this.scene.add(this.camera, sky);
    for (const g of Object.values(this.groups)) this.scene.add(g);
    this.controls = new OrbitControls(this.camera, this.canvas);
    this.controls.zoomToCursor = true;
    this.controls.addEventListener('change', () => this.render());
    this.resizer = new ResizeObserver(() => this.resize());
    this.resizer.observe(host);
    this.setMode(this.mode);
  }

  private material(color: number, opacity = 1) {
    const m = new THREE.MeshLambertMaterial({ color, flatShading: true, side: THREE.DoubleSide });
    if (opacity < 1) Object.assign(m, { transparent: true, opacity, depthWrite: false });
    this.materials.push(m);
    return m;
  }
  private geo(b: BodyMesh) {
    let g = this.geometry.get(b);
    if (!g) {
      g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.BufferAttribute(b.positions!, 3));
      g.setIndex(new THREE.BufferAttribute(b.index!, 1));
      g.computeBoundingSphere();
      this.geometry.set(b, g);
    }
    return g;
  }
  private add(group: THREE.Group, b: BodyMesh, m: THREE.Material, order = 0) {
    const mesh = new THREE.Mesh(this.geo(b), m);
    mesh.name = b.name;
    mesh.renderOrder = order;
    group.add(mesh);
  }
  private drawable(model?: ModelMeshes) {
    return new Map((model?.bodies || []).filter(b => b.visible && b.positions).map(b => [b.name, b]));
  }

  setModel(side: Side, model: ModelMeshes) {
    this.models[side] = model;
    const plain = this.material(COLORS.body);
    const group = this.groups[side];
    for (const b of this.drawable(model).values()) this.add(group, b, plain);
    const { before, after } = this.models;
    if (before && after) this.overlay(before, after);
    if (!this.fitted) this.fit();
    // Compile every material now so the first switch to a view doesn't stall.
    const shown = Object.values(this.groups).map(g => g.visible);
    for (const g of Object.values(this.groups)) g.visible = true;
    this.renderer.compile(this.scene, this.camera);
    Object.values(this.groups).forEach((g, i) => { g.visible = shown[i]; });
    this.render();
  }

  // Unchanged bodies are identical in both, so the overlay draws them once as a ghost.
  // Everything else is drawn from its own revision: added, removed, changed (both).
  private overlay(before: ModelMeshes, after: ModelMeshes) {
    const a = this.drawable(before), b = this.drawable(after);
    const ghost = this.material(COLORS.ghost, 0.2), added = this.material(COLORS.added);
    const removed = this.material(COLORS.removed, 0.55), changed = this.material(COLORS.changed);
    const old = this.material(COLORS.removed, 0.4);
    // Coincident faces should not flicker. Bias only the translucent prior
    // surface in depth, never move the vertices or affect measured geometry.
    Object.assign(old, { polygonOffset: true, polygonOffsetFactor: 1, polygonOffsetUnits: 3 });
    const diff: Diff = { unchanged: 0, added: 0, removed: 0, changed: 0 };
    const g = this.groups.overlay;
    for (const [name, x] of b) {
      const y = a.get(name);
      if (!y) { diff.added++; this.add(g, x, added); }
      else if (same(x, y)) { diff.unchanged++; this.add(g, x, ghost, 2); }
      else { diff.changed++; this.add(g, x, changed); this.add(g, y, old, 1); }
    }
    for (const [name, y] of a) if (!b.has(name)) { diff.removed++; this.add(g, y, removed, 1); }
    this.diff = diff;
  }

  // Overview batches have disjoint vertices per body. Recolour only the
  // previous/current ranges, keeping one draw call even for 14,555 bodies.
  private batches=new Map<string,{rows:[string,number,number?][]; painted:Set<string>;color:number}>();
  setBatch(key:string,b:OverviewBatch,color:number) {
    this.setLayer(key,{count:0,bodies:[]},color);
    const layer=this.layers.get(key)!;
    const g=new THREE.BufferGeometry();
    g.setAttribute('position',new THREE.BufferAttribute(b.positions,3));
    // The CAD faces' own normals: smooth across a face, sharp at its edges.
    g.setAttribute('normal',new THREE.BufferAttribute(b.normals,3,true));
    const rgb=new THREE.Color(color).toArray().map(c=>Math.round(c*255));
    const values=new Uint8Array(b.positions.length);
    for(let i=0;i<values.length;i+=3){values[i]=rgb[0];values[i+1]=rgb[1];values[i+2]=rgb[2];}
    g.setAttribute('color',new THREE.BufferAttribute(values,3,true));
    g.setIndex(new THREE.BufferAttribute(b.index,1));
    g.computeBoundingSphere();
    // Kept with the layer's other geometry, so replacing the layer disposes of it.
    this.geometry.set({name:b.name,visible:true,tolerance:0},g);
    const mesh=new THREE.Mesh(g,layer.material);
    mesh.name=b.name;
    mesh.position.fromArray(b.origin);
    mesh.scale.setScalar(b.step);
    layer.group.add(mesh);
    layer.material.color.set(0xffffff);
    layer.material.vertexColors=true;
    layer.material.flatShading=false;
    layer.material.needsUpdate=true;
    this.batches.set(key,{rows:b.rows,painted:new Set(),color});
    this.render();
  }

  // Assembly layers are independent of the Before/After comparison groups.
  // Each body is already in assembly millimetres. Do not center individual layers.
  private layers=new Map<string,{group:THREE.Group; material:THREE.MeshLambertMaterial}>();
  setLayer(key:string, model:ModelMeshes, color:number) {
    this.batches.delete(key);
    let layer=this.layers.get(key);
    if(!layer){
      const group=new THREE.Group();
      group.name=key;
      layer={group,material:this.material(color)};
      this.scene.add(group);this.layers.set(key,layer);
    }
    layer.material.color.set(color);
    layer.material.vertexColors=false;
    layer.material.flatShading=true;
    layer.material.needsUpdate=true;
    // Only the working layer is replaced after a finished edit. Keep orbit, zoom,
    // reference geometry and the renderer intact.
    const old=layer.group.children.map(m=>(m as THREE.Mesh).geometry);
    layer.group.clear();
    for(const [body,geometry] of this.geometry)if(old.includes(geometry)){
      this.geometry.delete(body);geometry.dispose();
    }
    for(const b of model.bodies)if(b.visible&&b.positions)this.add(layer.group,b,layer.material);
    this.render();
  }

  showLayer(key:string,visible:boolean,fade:boolean) {
    const layer=this.layers.get(key);
    if(!layer)return;
    layer.group.visible=visible;
    const m=layer.material;
    if(m.transparent!==fade){
      m.transparent=fade;m.opacity=fade?0.24:1;m.depthWrite=!fade;m.needsUpdate=true;
    }
    this.render();
  }

  private highlightMaterial?:THREE.MeshLambertMaterial;
  private relatedMaterial?:THREE.MeshLambertMaterial;
  // The picked body, and the other placements of a shared part (related) in a second colour.
  highlight(section?:string, body?:string, related:string[]=[]) {
    const others=new Set(related);
    for(const [key,layer] of this.layers)for(const child of layer.group.children){
      const mesh=child as THREE.Mesh, here=!!body && key===section;
      const batch=this.batches.get(key);
      if(batch) {
        const next=here?new Set([body!,...related]):new Set<string>();
        if(!batch.painted.size&&!next.size)continue;
        const attr=mesh.geometry.getAttribute('color'), index=mesh.geometry.index!;
        let start=0;
        const rgb=new THREE.Color();
        for(const [name,end] of batch.rows){
          if(batch.painted.has(name)||next.has(name)){
            rgb.set(!next.has(name)?batch.color:name===body?0x43efd0:0xc58bff);
            for(let i=start;i<end;i++)attr.setXYZ(index.getX(i),rgb.r,rgb.g,rgb.b);
          }
          start=end;
        }
        batch.painted=next;
        attr.needsUpdate=true;
        continue;
      }
      mesh.material=here && mesh.name===body ? (this.highlightMaterial ??= this.material(0x43efd0))
        : here && others.has(mesh.name) ? (this.relatedMaterial ??= this.material(0xc58bff)) : layer.material;
    }
    this.render();
  }

  pick(clientX:number,clientY:number) {
    const rect=this.canvas.getBoundingClientRect();
    if(!rect.width||!rect.height)return;
    const pt=new THREE.Vector2(2*(clientX-rect.left)/rect.width-1,1-2*(clientY-rect.top)/rect.height);
    const ray=new THREE.Raycaster();
    ray.setFromCamera(pt,this.camera);
    const visible=[...this.layers.values()].filter(l=>l.group.visible);
    const hit=ray.intersectObjects(visible.map(l=>l.group),true)[0];
    const section=hit?.object.parent?.name;
    if(!section)return;
    const batch=this.batches.get(section);
    if(!batch)return {section,body:hit.object.name};
    if(hit.faceIndex==null)return;
    const face=hit.faceIndex*3;
    const row=batch.rows.find(([,end])=>face<end);
    if(row)return {section,body:row[0]};
  }

  setMode(mode: CompareMode) {
    this.mode = mode;
    this.groups.before.visible = mode === 'before';
    this.groups.after.visible = mode === 'after';
    this.groups.overlay.visible = mode === 'overlay';
    this.render();
  }

  fit() {
    const box = new THREE.Box3();
    for (const g of [this.groups.before, this.groups.after]) if (g.children.length) box.expandByObject(g);
    for(const {group} of this.layers.values())if(group.visible)box.expandByObject(group);
    if (box.isEmpty()) return;
    this.fitted = true;
    const center = box.getCenter(new THREE.Vector3()), radius = Math.max(box.getSize(new THREE.Vector3()).length() / 2, 1);
    // SolidCraft's home view: isometric from front-right, Z up, orthographic.
    this.camera.position.copy(center).add(new THREE.Vector3(1, -1, 1).normalize().multiplyScalar(radius * 4));
    this.camera.near = radius * 0.01;
    this.camera.far = radius * 12;
    this.camera.zoom = 1;
    this.controls.target.copy(center);
    this.controls.update();
    this.camera.updateMatrixWorld();
    // Frame the box's corners as seen from this direction, not its bounding sphere.
    const span = { x: 1, y: 1 }, p = new THREE.Vector3();
    for (let i = 0; i < 8; i++) {
      p.set(i & 1 ? box.max.x : box.min.x, i & 2 ? box.max.y : box.min.y, i & 4 ? box.max.z : box.min.z)
        .applyMatrix4(this.camera.matrixWorldInverse);
      span.x = Math.max(span.x, Math.abs(p.x));
      span.y = Math.max(span.y, Math.abs(p.y));
    }
    this.span = span;
    this.resize();
  }

  private resize() {
    const w = Math.max(this.host.clientWidth, 1), h = Math.max(this.host.clientHeight, 1);
    this.renderer.setSize(w, h, false);
    const aspect = w / h, v = Math.max(this.span.y, this.span.x / aspect) * 1.12;
    Object.assign(this.camera, { left: -v * aspect, right: v * aspect, top: v, bottom: -v });
    this.camera.updateProjectionMatrix();
    this.render();
  }

  render() {
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.renderer.render(this.scene, this.camera);
    });
  }

  dispose() {
    cancelAnimationFrame(this.frame);
    this.resizer.disconnect();
    this.controls.dispose();
    for (const g of new Set(this.geometry.values())) g.dispose();
    for (const m of this.materials) m.dispose();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.canvas.remove();
  }
}
