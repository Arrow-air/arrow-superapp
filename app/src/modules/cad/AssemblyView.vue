<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { CompareScene } from './CompareScene';
import { publicDisplay, readMeshes, type ModelMeshes } from './CompareLoader';
import { isSection, sections, type ReadSection, type Section, type WorkingView } from './assembly';

const props = defineProps<{
  sha:string; origin:string; read:ReadSection; disabled?:boolean;
  working?:WorkingView; candidate?:boolean;
}>();
const emit = defineEmits<{edit:[key:Section]; inspect:[key:Section]; download:[key:Section]; refresh:[]}>();
const root=ref<HTMLElement>(), stage=ref<HTMLElement>(), readers=ref<HTMLElement>();
const selected=ref<Section>(), picked=ref(''), expanded=ref(false);
const active=computed(()=>sections.find(s=>s.key===selected.value));
const layers=ref(sections.map(s=>({...s, visible:true, names:[] as string[], note:'Loading…', loading:true})));
const shown=computed(()=>layers.value.reduce((n,l)=>n+(l.visible?l.names.length:0),0));
const ready=computed(()=>layers.value.filter(l=>!l.note).length);
const isolated=computed(()=>layers.value.filter(l=>l.visible).length===1);
const failure=ref(''), manual=ref(false);
const controller=new AbortController(), signal=controller.signal;
let scene:CompareScene|undefined, down:{x:number;y:number;id:number}|undefined;
type Layer = typeof layers.value[number];

function paint(){
  for(const l of layers.value)scene?.showLayer(l.key,l.visible,!!selected.value&&selected.value!==l.key);
  scene?.highlight(selected.value,picked.value);
}
function select(key:Section,name=''){
  const layer=layers.value.find(l=>l.key===key)!;
  if(isolated.value && !layer.visible)for(const l of layers.value)l.visible=false;
  layer.visible=true;
  selected.value=key; picked.value=name;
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
  paint();
}
function toggle(layer:Layer){
  layer.visible=!layer.visible;
  if(!layer.visible && selected.value===layer.key){selected.value=undefined;picked.value='';}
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
async function load(l:Layer,build=false){
  // Readers only receive one exact source at a time. The active editor layer
  // is supplied by the workspace, never replaced with its main equivalent.
  if(!scene||l.key===props.working?.name||signal.aborted)return;
  l.loading=true;l.note='Loading…';
  if(build)manual.value=true;
  try{
    const text=await props.read(l.key,props.sha);
    if(signal.aborted)return;
    const model=build ? await readMeshes({origin:props.origin,part:l.key,base:props.sha,draft:'',
      expected:0,label:l.label,document:text,host:readers.value!,signal,progress:t=>l.note=t})
      : await publicDisplay(props.origin,text,signal,l.key);
    if(model)install(l,model);
    else l.note=props.working?'No verified preview · build it in the library':'No verified preview';
  }catch{l.note='Preview unavailable';}
  finally{l.loading=false;if(build)manual.value=false;}
}
function workingModel(model?:ModelMeshes){
  if(!props.working||!scene)return;
  const l=layers.value.find(item=>item.key===props.working!.name)!;
  if(!model){l.note='Waiting for editor…';return;}
  try{install(l,model);}catch{l.note='Preview unavailable';}
}
watch(()=>props.working?.model,workingModel);
async function expand(){
  try{
    if(document.fullscreenElement===root.value)await document.exitFullscreen();
    else await root.value?.requestFullscreen();
  }catch{ /* The inline view and all actions remain available. */ }
}
const fullscreen=()=>expanded.value=document.fullscreenElement===root.value;
const canExpand=document.fullscreenEnabled;
async function action(kind:'edit'|'inspect'|'download'){
  const key=selected.value;
  if(!key||props.disabled||props.working||manual.value)return;
  if(expanded.value)await expand();
  if(signal.aborted)return;
  if(kind==='edit')emit('edit',key);
  else if(kind==='inspect')emit('inspect',key);
  else emit('download',key);
}
onMounted(()=>{
  try{scene=new CompareScene(stage.value!);}
  catch{failure.value='3D needs WebGL. You can still select a section.';return;}
  document.addEventListener('fullscreenchange',fullscreen);
  if(props.working)workingModel(props.working.model);
  for(const layer of layers.value)void load(layer);
});
onBeforeUnmount(()=>{
  controller.abort();scene?.dispose();
  document.removeEventListener('fullscreenchange',fullscreen);
});
</script>

<template>
  <section ref="root" class="assembly" :class="{reference:working}" :aria-label="working?'Assembly reference':'Caribou assembly'">
    <div class="top">
      <strong>{{working?'Assembly reference':'Caribou PT1.5'}}</strong>
      <span class="meta">{{candidate?'Review':working?'Base':'main'}} · {{sha.slice(0,8)}}</span>
      <span class="count" role="status">{{failure?'3D unavailable':(ready===2?'':ready+'/2 loaded · ')+shown+(shown===1?' body':' bodies')}}</span>
      <button v-if="canExpand&&!working" @click="expand">{{expanded?'Exit full screen':'Full screen'}}</button>
    </div>
    <div class="main">
      <div class="tree" role="group" aria-label="Sections">
        <div class="heading">Sections</div>
        <div class="layer" v-for="l in layers" :key="l.key">
          <div class="entry">
            <button class="select" :aria-pressed="selected===l.key" @click="select(l.key)">
              <i :style="{background:'#'+l.color.toString(16)}"></i>
              <span>{{l.label}}<small v-if="l.key===working?.name">Working copy</small></span>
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
            <template v-if="!l.loading && l.key!==working?.name">
              <button :disabled="manual" @click="load(l)">Retry</button>
              <button v-if="!working" :disabled="manual||disabled" @click="load(l,true)">Build preview</button>
            </template>
          </div>
          <details v-if="l.names.length&&!working">
            <summary>Parts in {{l.label}}</summary>
            <div class="parts">
              <button v-for="(name,i) in l.names" :key="i" :aria-pressed="selected===l.key&&picked===name"
                :title="name" @click="select(l.key,name)">{{name}}</button>
            </div>
          </details>
        </div>
        <div class="tools">
          <button @click="reset">Show all</button>
          <button :disabled="!selected||isolated" @click="isolate">Isolate</button>
          <button :disabled="!shown" @click="scene?.fit()">Fit</button>
        </div>
      </div>
      <div class="viewport">
        <div ref="stage" class="stage" aria-label="Drag to orbit, scroll to zoom, select a part to highlight it"
          @pointerdown="start" @pointerup="pick" @pointercancel="down=undefined"></div>
        <span class="overlay" v-if="failure||!shown">{{failure||(ready===2?'All parts hidden':layers.some(l=>l.loading)?'Loading assembly…':'No visible preview')}}</span>
        <span v-else class="hint">{{picked||'Drag to orbit · Scroll to zoom'}}</span>
      </div>
    </div>
    <div v-if="working" class="foot">
      <span>Reference only · independent camera</span>
      <span role="status" :class="{warn:working.stale}">{{working.note}}</span>
      <button v-if="working.stale" @click="emit('refresh')">Refresh reference</button>
    </div>
    <div v-else class="foot">
      <strong v-if="active">{{active.label}}</strong>
      <span v-else>Select a part or section to edit a copy.</span>
      <div v-if="selected" class="actions">
        <button class="accent" :disabled="disabled||manual" @click="action('edit')">Edit a copy</button>
        <button :disabled="disabled||manual" @click="action('inspect')">Open SolidCraft</button>
        <button :disabled="disabled||manual" @click="action('download')">Download .sc</button>
      </div>
    </div>
    <div ref="readers" class="readers" aria-hidden="true"></div>
  </section>
</template>
<style scoped>
.assembly {grid-column:1/-1;display:flex;flex-direction:column;position:relative;min-width:0;overflow:hidden;background:#1c2028;color:#edf2fc;font-size:13px;line-height:1.4;border:1px solid #363e4b;border-radius:14px}
.top,.tools,.actions,.foot,.entry,.select {display:flex;align-items:center;gap:6px}
.top,.foot {padding:11px 16px;gap:10px;flex-wrap:wrap}
.top {border-bottom:1px solid #363e4b}
.foot {border-top:1px solid #363e4b;min-height:56px;color:#c5d0e0}
strong {color:white;font-size:15px}
.meta,.qty,.heading,small,.count,.notice {font-size:12px;color:#b7c5da}
.count,.actions,.qty {margin-left:auto}
.actions,.tools {flex-wrap:wrap}
.main {display:flex;flex:1;min-height:0}
.tree {flex:0 0 252px;padding:14px;max-height:clamp(350px,46vh,600px);overflow:auto}
.heading {letter-spacing:.1em;text-transform:uppercase;margin-bottom:10px;font-weight:600;font-size:11px}
.layer+.layer {margin-top:8px}
button {font:inherit;border-radius:7px;color:#ebf1ff;background:#303845;border:1px solid #475366;padding:7px 10px;cursor:pointer}
button:hover:not(:disabled),summary:hover {background:#3c485a}
button[aria-pressed=true] {background:#293f68;border-color:#80a5ef}
button.accent {background:#405bc2;border-color:#7796ff;font-weight:600}
button.accent:hover:not(:disabled) {background:#4868d5}
button:disabled {opacity:.45;cursor:default}
button:focus-visible,summary:focus-visible {outline:2px solid #99baff;outline-offset:1px}
.select {flex:1;text-align:left;min-height:40px;gap:8px;font-weight:550}
.select i {width:10px;height:10px;flex:none;border-radius:3px}
.select small {display:block;color:#89e8cb}
.eye {display:grid;place-items:center;padding:8px;background:transparent;border-color:transparent}
.eye.off {color:#8391a6}
summary,.notice {padding:6px 4px 6px 12px;color:#aebbce;font-size:12px;cursor:pointer}
.notice button {padding:4px 6px;margin-top:4px}
.parts {max-height:160px;overflow:auto;padding:2px}
.parts button {display:block;text-align:left;width:100%;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;font-size:11px;background:transparent;border-color:transparent}
.parts button[aria-pressed=true] {color:#7af8dd;background:#263b42}
.tools {margin-top:14px}
.viewport {flex:1;position:relative;min-width:0;min-height:clamp(350px,46vh,600px);background:#262b34}
.stage {position:absolute;inset:0;touch-action:none}
.stage :deep(canvas) {display:block;width:100%;height:100%}
.overlay,.hint {position:absolute;pointer-events:none;left:50%;transform:translateX(-50%);width:max-content;max-width:96%;text-align:center;background:#141922d9;padding:5px 10px;border-radius:6px}
.overlay {top:40%}
.hint {bottom:10px;font-size:12px;color:#d6e0ef;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.readers {position:absolute;left:-9000px;width:1px;height:1px;pointer-events:none;overflow:hidden}
.assembly:fullscreen {border:none;border-radius:0;width:100vw;height:100dvh;overflow:auto}
.assembly:fullscreen .tree {max-height:none}
.assembly.reference {flex:0 0 clamp(315px,27vw,540px);border-radius:0;overflow:auto}
.reference .main {flex-direction:column-reverse;min-height:310px}
.reference .viewport {min-height:130px}
.reference .tree {flex:none;max-height:250px;padding:10px}
.reference .heading {display:none}
.reference .tools {margin-top:8px}
.reference .top,.reference .foot {padding:10px;gap:5px;font-size:12px}
.reference .foot {justify-content:space-between}
.warn {color:#ffc580}
@media(max-width:820px){
  .assembly:not(.reference) .main {flex-direction:column-reverse;flex:auto}
  .tree {max-height:none;flex:none;padding:10px}
  .viewport {min-height:clamp(225px,36vh,355px)}
  .heading {display:none}
  .tools {margin-top:8px}
  .top,.foot {padding:10px;gap:6px}
  .actions {margin-left:0}
  .actions button {font-size:12px;padding:7px}
  .assembly.reference {flex:0 0 36%;min-height:155px}
  .reference .main {flex-direction:row;min-height:150px}
  .reference .tree {width:47%;padding:4px}
  .reference .viewport {min-height:140px}
  .reference .tree button {padding:4px;font-size:11px}
}
</style>
