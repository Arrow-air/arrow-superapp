<script setup lang="ts">
import {onMounted,onBeforeUnmount,ref} from 'vue';
import {onBeforeRouteUpdate} from 'vue-router';
import {CompareScene} from './CompareScene';
import {publicDisplay} from './CompareLoader';
const props=defineProps<{name:string;label:string;text:string;sha:string;origin:string;editable:boolean}>();
const emit=defineEmits<{close:[];open:[edit:boolean]}>();
const box=ref<HTMLDialogElement>(), stage=ref<HTMLElement>(), count=ref(0);
const abort=new AbortController();
let scene:CompareScene|undefined;
onMounted(async()=>{
  box.value?.showModal();
  try{
    const result=await publicDisplay(props.origin,props.text,abort.signal,props.name);
    if(abort.signal.aborted)return;
    if(!result)throw Error('No exact preview');
    scene=new CompareScene(stage.value!);
    scene.setModel('after',result);
    count.value=result.count;
  }catch{if(!abort.signal.aborted)emit('open',false);}
});
onBeforeRouteUpdate(()=>emit('close'));
onBeforeUnmount(()=>{abort.abort();scene?.dispose();box.value?.close();});
</script>

<template>
  <dialog ref="box" aria-label="3D preview" @cancel.prevent="emit('close')">
    <header>
      <strong>{{label}}</strong>
      <small role="status">{{count ? count+' bodies' : 'Loading preview…'}} · {{sha.slice(0,8)}}</small>
      <span class="spacer"/>
      <button v-if="count" @click="scene?.fit()">Fit</button>
      <button @click="emit('open',false)">Open SolidCraft</button>
      <button v-if="editable" class="primary" @click="emit('open',true)">Edit a copy</button>
      <button @click="emit('close')">Close</button>
    </header>
    <div class="stage" ref="stage" aria-label="Orbit and zoom the design"></div>
    <footer>Drag to orbit · Scroll to zoom · Preview only. Open SolidCraft to measure or edit.</footer>
  </dialog>
</template>
<style scoped>
dialog {padding:0;margin:0;width:100vw;height:100dvh;max-width:none;max-height:none;background:#262b35;color:#ebeff5;border:none}
dialog[open]{display:flex;flex-direction:column}
.stage{flex:1;min-height:0;touch-action:none}
.stage :deep(canvas){display:block;width:100%;height:100%}
header,footer{display:flex;flex-wrap:wrap;align-items:center;gap:8px;padding:12px 16px;background:#1c2028}
footer,small{color:#ccd5e1;font-size:13px}
.spacer{flex:1}
button{cursor:pointer;border-radius:6px;color:inherit;background:#343b47;padding:7px 12px;border:1px solid #5b6577}
button.primary{background:#3859c4;border-color:#678bfc}
</style>
