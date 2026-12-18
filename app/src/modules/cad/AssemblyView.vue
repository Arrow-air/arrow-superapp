<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from 'vue';
import { CompareScene } from './CompareScene';
import { publicDisplay, readMeshes, type ModelMeshes } from './CompareLoader';
import { overviewLayer } from './QuickMesh';
import { isDetail, aircraftDownload, aircraftMegabytes, airframeCache, isFullRelease, releaseOfSections } from './assembly';
import { isSection, sections, type ReadSection, type Section } from './assembly';
import { posterFor } from './posters';
import LinkedPart, { type LinkedInfo } from './LinkedPart.vue';
import { chooseScope, independentIn } from './linkedChoice';

const props = defineProps<{
  sha:string; origin:string; read:ReadSection; disabled?:boolean;
  names:Section[]; candidate?:boolean;
  // False on a phone: editing and the full SolidCraft view need a computer.
  editable?:boolean;
}>();
const emit = defineEmits<{open:[]; edit:[key:Section]; download:[key:Section];
  // What is selected, for the page's next step (and the editor to start opening it), and a hand
  // on an Edit button (the editor starts loading).
  selected:[selection:{section:Section;part:string}|null]; intent:[]}>();
const root=ref<HTMLElement>(), stage=ref<HTMLElement>(), readers=ref<HTMLElement>();
const selected=ref<Section>(), picked=ref(''), expanded=ref(false);
const active=computed(()=>sections.find(s=>s.key===selected.value));
// A shared part's placements (LinkedPart.vue); Make this one independent once the editor has it.
const linked=shallowRef<LinkedInfo>();
const canSplit=computed(()=>independentIn.value[props.origin]===true);
watch(picked,()=>{linked.value=undefined;});
watch([selected,picked],([section,part])=>emit('selected',section?{section,part}:null),{immediate:true});
const shownIn=(key:Section)=>layers.value.find(l=>l.key===key)?.names ?? [];
function found(info?:LinkedInfo){linked.value=info;paint();}
const layers=ref(sections.filter(s=>props.names.includes(s.key)).map(s=>({...s, visible:true, names:[] as string[], note:'Loading…', loading:true, bytes:0})));
const shown=computed(()=>layers.value.reduce((n,l)=>n+(l.visible?l.names.length:0),0));
const total=layers.value.length;
// Every section of a complete release (ten in the 17 Dec one, nine since Longshot was taken out on
// 18 Dec): the newest such release, edited or not, until the exact one is known (`release`).
const whole=releaseOfSections(props.names)?.hash ?? '';
const searches=ref<Record<string,string>>({});
function matches(layer:Layer){
  const term=searches.value[layer.key]?.trim().toLowerCase();
  if(layer.names.length<=100)return layer.names;
  return (term?layer.names.filter(n=>n.toLowerCase().includes(term)):layer.names).slice(0,100);
}
const ready=computed(()=>layers.value.filter(l=>!l.note).length);
const isolated=computed(()=>layers.value.filter(l=>l.visible).length===1);
const failure=ref(''), manual=ref(false);
// A still picture of this exact revision while the 3D loads (posters.ts), until
// someone changes what is shown.
const poster=ref(''), touched=ref(false), release=ref('');
const posterShown=computed(()=>
  !!poster.value && !touched.value && !failure.value && layers.value.some(l=>l.loading));
// What is loading now, with its download size once the revision is matched.
const megabytes=(bytes:number)=>(bytes/1e6).toFixed(1)+' MB';
const progress=computed(()=>{
  const l=layers.value.find(l=>l.loading);
  if(!l)return '';
  return 'Loading '+l.label.toLowerCase()+(l.bytes ? ' · '+megabytes(l.bytes) : '…');
});
const controller=new AbortController(), signal=controller.signal;
let scene:CompareScene|undefined, down:{x:number;y:number;id:number}|undefined;
type Layer = typeof layers.value[number];

function paint(){
  for(const l of layers.value)scene?.showLayer(l.key,l.visible,!!selected.value&&selected.value!==l.key);
  scene?.highlight(selected.value,picked.value,linked.value?.names);
}
function select(key:Section,name=''){
  const layer=layers.value.find(l=>l.key===key)!;
  if(isolated.value && !layer.visible)for(const l of layers.value)l.visible=false;
  layer.visible=true;
  selected.value=key; picked.value=name;
  touched.value=true;
  paint();
}
function reset(){
  selected.value=undefined; picked.value='';
  for(const l of layers.value)l.visible=true;
  paint();
}
function isolate(){
  if(!selected.value)return;
  for(const l of layers.value)l.visible=l.key===selected.value;
  touched.value=true;
  paint();
}
function toggle(layer:Layer){
  layer.visible=!layer.visible;
  if(!layer.visible && selected.value===layer.key){selected.value=undefined;picked.value='';}
  touched.value=true;
  paint();
}
function start(e:PointerEvent){
  down=e.isPrimary && e.button===0 ? {x:e.clientX,y:e.clientY,id:e.pointerId} : undefined;
}
function pick(e:PointerEvent){
  const pt=down;down=undefined;
  if(!pt||pt.id!==e.pointerId||Math.hypot(pt.x-e.clientX,pt.y-e.clientY)>4)return;
  const hit=scene?.pick(e.clientX,e.clientY);
  if(hit && isSection(hit.section))select(hit.section,hit.body);
  else {selected.value=undefined;picked.value='';paint();}
}

function install(l:Layer,model:ModelMeshes){
  if(!scene||signal.aborted)return;
  if(!model.count || model.bodies.some(b=>b.error) || model.count!==model.bodies.length)
    throw Error('Incomplete assembly layer');
  const first=!l.names.length;
  scene.setLayer(l.key,model,l.color);
  l.names=model.bodies.filter(b=>b.visible&&b.positions).map(b=>b.name);
  l.note=''; l.loading=false;
  if(selected.value===l.key && !l.names.includes(picked.value))picked.value='';
  paint();
  if(first)scene.fit();
}
async function load(l:Layer,build=false,source?:Promise<string>){
  // Never rebuild a missing preview in SolidCraft without a user action.
  if(!scene||signal.aborted)return;
  l.loading=true;l.note='Loading…';l.bytes=0;
  if(build)manual.value=true;
  try{
    const text=await (source||props.read(l.key,props.sha));
    if(signal.aborted)return;
    const sized=(bytes:number)=>{
      l.bytes=bytes;
      l.note='Loading · '+megabytes(bytes);
    };
    // Every published section has an overview layer (its parts once, placed); the airframe's
    // display meshes are only a fallback here, and a native section has nothing else to show.
    if(!build){
      const batch=await overviewLayer(l.key,text,signal,sized);
      if(signal.aborted || !scene)return;
      if(batch){
        scene.setBatch(l.key,batch,l.color);
        l.names=batch.rows.map(([n])=>n);
        l.note='';l.loading=false;
        if(selected.value===l.key && !l.names.includes(picked.value))picked.value='';
        paint();scene.fit();
        return;
      }
      if(isDetail(l.key)){l.note='No verified preview';return;}
    }
    const model=build ? await readMeshes({origin:props.origin,part:l.key,base:props.sha,draft:'',
      expected:0,label:l.label,document:text,host:readers.value!,signal,progress:t=>l.note=t})
      : await publicDisplay(props.origin,text,signal,l.key,sized);
    if(model)install(l,model);
    else l.note='No verified preview';
  }catch{l.note='Preview unavailable';}
  finally{l.loading=false;if(build)manual.value=false;}
}

// The first view. Start reading every section's source (small JSON) at once,
// then load the frame's display before the sections that attach to it, so
// nothing appears floating in empty space. Retry and Build preview are not held.
async function firstView(){
  const sources=new Map(layers.value.map(l=>[l.key,props.read(l.key,props.sha)]));
  // Each section reports its own failure when its turn comes.
  for(const source of sources.values())source.catch(()=>{});
  void findPoster(sources);
  const frame=layers.value.find(l=>l.key==='frame');
  const rest=layers.value.filter(l=>l!==frame);
  if(frame){
    for(const l of rest)l.note='Waiting for the frame';
    await load(frame,false,sources.get(frame.key));
  }
  await Promise.all(rest.map(l=>load(l,false,sources.get(l.key))));
}
async function findPoster(sources:Map<Section,Promise<string>>){
  try{
    const items=await Promise.all([...sources].map(async([key,text])=>({key,text:await text})));
    // The complete release these exact sources belong to (releases.ts), for the desktop download.
    void airframeCache(items).then(hash=>{ if(isFullRelease(hash))release.value=hash; },()=>{});
    const url=await posterFor(items);
    // Too late once the 3D has started to appear: never cover it again.
    if(url && !signal.aborted && !layers.value.some(l=>l.names.length))poster.value=url;
  }catch{ /* The picture is optional; the 3D view loads either way. */ }
}
async function expand(){
  try{
    if(document.fullscreenElement===root.value)await document.exitFullscreen();
    else await root.value?.requestFullscreen();
  }catch{ /* The inline view and all actions remain available. */ }
}
const fullscreen=()=>expanded.value=document.fullscreenElement===root.value;
const canExpand=document.fullscreenEnabled;
async function action(kind:'open'|'edit'|'download',scope?:'all'|'one'){
  const key=selected.value;
  if(props.disabled||manual.value)return;
  if(expanded.value)await expand();
  if(signal.aborted)return;
  if(kind==='open')return emit('open');
  if(!key)return;
  if(kind==='edit'){
    const l=linked.value;
    chooseScope(l&&scope ? {section:key,sha:props.sha,scope,component:l.component,path:[...l.path],
      placements:l.placements,part:l.part,title:l.title,instance:l.instance} : undefined);
    emit('edit',key);
  }
  else emit('download',key);
}
onMounted(()=>{
  try{scene=new CompareScene(stage.value!);}
  catch{failure.value='3D needs WebGL. You can still select a section.';return;}
  document.addEventListener('fullscreenchange',fullscreen);
  void firstView();
});
onBeforeUnmount(()=>{
  controller.abort();scene?.dispose();
  document.removeEventListener('fullscreenchange',fullscreen);
});
</script>

<template>
  <section ref="root" class="assembly" aria-label="Caribou assembly">
    <div class="top">
      <div class="identity">
        <strong>Caribou PT1.5</strong>
        <span class="meta">{{candidate?'Review':'main'}} · {{sha.slice(0,8)}}</span>
        <span class="count" role="status">{{failure?'3D unavailable':(ready===total?'':ready+'/'+total+' loaded · ')+shown+(shown===1?' body':' bodies')}}</span>
      </div>
      <button v-if="editable!==false" class="launch" :disabled="disabled||manual" aria-haspopup="dialog"
        :title="whole?'Open all '+total+' sections in SolidCraft':'Open the full airframe in SolidCraft'" @click="action('open')">
        <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linejoin="round" aria-hidden="true">
          <path d="m12 2 9 5v10l-9 5-9-5V7zM3 7l9 5 9-5M12 12v10"/>
        </svg>
        Open in SolidCraft
      </button>
      <button v-if="canExpand" class="expand" :aria-label="expanded?'Exit full screen':'Full screen'"
        :title="expanded?'Exit full screen':'Expand quick preview'" @click="expand">
        <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true">
          <path :d="expanded?'M3 8h5V3m8 0v5h5M3 16h5v5m8 0v-5h5':'M3 9V3h6m6 0h6v6M3 15v6h6m6 0h6v-6'"/>
        </svg>
      </button>
    </div>
    <div class="main">
      <div class="tree" role="group" aria-label="Sections">
        <div class="heading">Sections</div>
        <div class="layer design" v-for="l in layers" :key="l.key">
          <div class="entry">
            <button class="select" :aria-pressed="selected===l.key" @click="select(l.key)">
              <i :style="{background:'#'+l.color.toString(16)}"></i>
              <span>{{l.label}}</span>
              <span v-if="!l.note" class="qty">{{l.names.length}}</span>
            </button>
            <button class="eye" :class="{off:!l.visible}" :aria-label="(l.visible?'Hide ':'Show ')+l.label" @click="toggle(l)">
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" aria-hidden="true">
                <path d="M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12Z"/><circle cx="12" cy="12" r="3"/>
                <path v-if="!l.visible" d="M2 2l20 20"/>
              </svg>
            </button>
          </div>
          <div v-if="l.note&&!failure" class="notice">{{l.note}}
            <template v-if="!l.loading">
              <button :disabled="manual" @click="load(l)">Retry</button>
              <button v-if="!isDetail(l.key)" :disabled="manual||disabled" @click="load(l,true)">Build preview</button>
              <button v-else-if="editable!==false" :disabled="manual||disabled" @click="select(l.key);action('edit')">Open section</button>
            </template>
          </div>
          <details v-if="l.names.length">
            <summary>Parts in {{l.label}}</summary>
            <div class="parts">
              <input v-if="l.names.length>100" v-model="searches[l.key]" type="search" :aria-label="'Search '+l.label"
                placeholder="Search parts · first 100 results" />
              <button v-for="(name,i) in matches(l)" :key="i" :aria-pressed="selected===l.key&&picked===name"
                :class="{related:selected===l.key&&linked?.names.includes(name)}" :title="name" @click="select(l.key,name)">{{name}}</button>
            </div>
          </details>
        </div>
        <div class="tools">
          <button @click="reset">Show all</button>
          <button v-if="total>1" :disabled="!selected||isolated" @click="isolate">Isolate</button>
          <button :disabled="!shown" @click="scene?.fit()">Fit</button>
        </div>
      </div>
      <div class="viewport">
        <div ref="stage" class="stage" aria-label="Drag to orbit, scroll to zoom, select a part to highlight it"
          @pointerdown="start" @pointerup="pick" @pointercancel="down=undefined"></div>
        <img v-if="posterShown" class="poster" :src="poster" draggable="false" @error="poster=''"
          alt="Caribou PT1.5 at this revision, a still image while the 3D view loads">
        <span v-if="posterShown" class="hint">Still image · {{progress}}</span>
        <span v-else-if="failure||!shown" class="overlay">{{failure||(ready===total?'All parts hidden':progress||'No visible preview')}}</span>
        <span v-else class="hint">{{picked||'Drag to orbit · Scroll to zoom'}}</span>
      </div>
    </div>
    <div class="foot">
      <strong v-if="active">{{active.label}}</strong>
      <span v-else>Select a part or section to edit or download it.</span>
      <LinkedPart v-if="active&&picked" :section="active.key" :sha="sha" :read="read" :picked="picked"
        :names="shownIn(active.key)" @found="found"/>
      <div v-if="selected" class="actions">
        <span v-if="editable===false" class="computer">Editing works on a computer</span>
        <template v-else-if="linked">
          <button class="accent" :disabled="disabled||manual" @click="action('edit','all')"
            @pointerenter="emit('intent')" @focus="emit('intent')">Edit all {{linked.placements}}</button>
          <button v-if="canSplit && !isDetail(selected)" :disabled="disabled||manual" @click="action('edit','one')"
            @pointerenter="emit('intent')" @focus="emit('intent')">Make this one independent</button>
        </template>
        <button v-else class="accent" :disabled="disabled||manual" @click="action('edit')"
          @pointerenter="emit('intent')" @focus="emit('intent')">Edit a copy</button>
        <button :disabled="disabled||manual" @click="action('download')">Download .sc</button>
      </div>
    </div>
    <div ref="readers" class="readers" aria-hidden="true"></div>
    <div v-if="whole" class="release">
      <span>Choose a section to save a draft. Opening all {{total}} in SolidCraft can take 2–3 minutes. Heavy sections start hidden; show them there one at a time.</span>
      <a :href="aircraftDownload(release||whole)" referrerpolicy="no-referrer">Download full PT1.5 release for SolidCraft desktop · {{aircraftMegabytes(release||whole)}} MB .sc</a>
    </div>
  </section>
</template>
<style scoped>
.release { display:flex;flex-wrap:wrap;align-items:center;gap:6px 14px;padding:9px 14px;border-top:1px solid #3b414b;color:#c1ccdd;font-size:12px; }
.release span { flex:1 1 290px; }
.release a { color:#b9d7ff;text-decoration:underline;text-underline-offset:3px; }
.parts input { width:100%;padding:6px;color:inherit;background:#242b38;border:1px solid #50596a;border-radius:5px; }

.assembly {grid-column:1/-1;display:flex;flex-direction:column;position:relative;min-width:0;overflow:hidden;background:#1c2028;color:#edf2fc;font-size:13px;line-height:1.4;border:1px solid #363e4b;border-radius:14px}
.top,.tools,.actions,.foot,.entry,.select {display:flex;align-items:center;gap:6px}
.top,.foot {padding:6px 12px;gap:10px;flex-wrap:wrap}
.top {border-bottom:1px solid #363e4b}
.identity {display:flex;align-items:center;flex-wrap:wrap;gap:2px 10px;flex:1;min-width:100px}
.launch {display:flex;align-items:center;gap:7px;white-space:nowrap;min-height:36px}
.computer {font-size:12px;color:#b7c5da}
.foot {border-top:1px solid #363e4b;min-height:47px;color:#c5d0e0}
strong {color:white;font-size:15px}
.meta,.qty,.heading,small,.count,.notice {font-size:12px;color:#b7c5da}
.count,.actions,.qty {margin-left:auto}
.actions,.tools {flex-wrap:wrap}
.main {display:flex;flex:1;min-height:0}
.tree {flex:0 0 248px;padding:10px 12px;max-height:clamp(228px,28vh,300px);overflow:auto}
.heading {letter-spacing:.1em;text-transform:uppercase;margin-bottom:6px;font-weight:600;font-size:11px}
.layer+.layer {margin-top:4px}
button {font:inherit;border-radius:7px;color:#ebf1ff;background:#303845;border:1px solid #475366;padding:6px 10px;cursor:pointer}
button:hover:not(:disabled),summary:hover {background:#3c485a}
button[aria-pressed=true] {background:#293f68;border-color:#80a5ef}
button.accent {background:#405bc2;border-color:#7796ff;font-weight:600}
button.accent:hover:not(:disabled) {background:#4868d5}
button:disabled {opacity:.45;cursor:default}
button:focus-visible,summary:focus-visible {outline:2px solid #99baff;outline-offset:1px}
.select {flex:1;text-align:left;min-height:34px;gap:8px;font-weight:550}
.select i {width:10px;height:10px;flex:none;border-radius:3px}
.expand {display:grid;place-items:center;padding:6px;background:transparent;border-color:transparent}
.eye {display:grid;place-items:center;padding:8px;background:transparent;border-color:transparent}
.eye.off {color:#8391a6}
summary,.notice {padding:6px 4px 6px 12px;color:#aebbce;font-size:12px;cursor:pointer}
.notice button {padding:4px 6px;margin-top:4px}
.parts {max-height:160px;overflow:auto;padding:2px}
.parts button {display:block;text-align:left;width:100%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-size:11px;background:transparent;border-color:transparent}
.parts button[aria-pressed=true] {color:#7af8dd;background:#263b42}
.parts button.related:not([aria-pressed=true]) {color:#dcbcff}
.tools {margin-top:8px}
.viewport {flex:1;position:relative;min-width:0;min-height:clamp(228px,28vh,300px);background:#262b34}
.stage {position:absolute;inset:0;touch-action:none}
.stage :deep(canvas) {display:block;width:100%;height:100%}
.overlay,.hint {position:absolute;pointer-events:none;left:50%;transform:translateX(-50%);width:max-content;max-width:96%;text-align:center;background:#141922d9;padding:3px 8px;border-radius:6px}
.overlay {top:40%}
.poster {position:absolute;inset:0;width:100%;height:100%;object-fit:contain;background:#262b34;user-select:none}
.hint {bottom:4px;font-size:12px;color:#d6e0ef;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.readers {position:absolute;left:-9000px;width:1px;height:1px;pointer-events:none;overflow:hidden}
.assembly:fullscreen {border:none;border-radius:0;width:100vw;height:100dvh;overflow:auto}
.assembly:fullscreen .tree {max-height:none}
@media(max-width:740px){
  .main {flex-direction:column-reverse}
  .tree {max-height:none;flex:none;padding:7px 10px}
  .viewport {min-height:clamp(175px,24vh,230px)}
  .heading {display:none}
  .tools {margin-top:6px}
  .top,.foot {padding:5px 9px;gap:6px}
  .meta,.count,.hint {font-size:11px}
  .top strong {font-size:14px}
  .launch {font-size:12px;padding:7px 9px;min-height:40px}
  .foot strong {font-size:13px}
  .actions button {font-size:12px;padding:6px}
  summary {padding-block:3px}
  .expand {padding:4px}
}
@media(max-width:540px){
  .meta {display:none}
  .identity {flex-direction:column;align-items:flex-start}
  .count {margin-left:0}
}
@media(max-width:380px){.launch svg {display:none}}
</style>
