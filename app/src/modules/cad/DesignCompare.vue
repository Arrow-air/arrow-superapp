<script setup lang="ts">
import { ref } from 'vue';
import CompareView from './CompareView.vue';
import type { CompareMode } from './CompareScene';
defineProps<{ before:string; after:string }>();
const emit=defineEmits<{ inspected:[] }>();
const origin=new URL(import.meta.env.VITE_CAD_ORIGIN || 'https://cad-preview-editor.arrowair.com').origin;
const mode=ref<CompareMode>('overlay'), status=ref('Preparing comparison…'), failed=ref(false), serial=ref(0);
const labels:Record<CompareMode,string>={before:'Before',after:'After',overlay:'Overlay'};
function state(value:{text:string;failed:boolean;complete?:boolean}){
  status.value=value.text;failed.value=value.failed;
  if(value.complete)emit('inspected');
}
</script>
<template>
  <section class="viewer" aria-label="Compare design revisions">
    <div class="bar">
      <button v-for="(label,m) of labels" :key="m" type="button" :aria-pressed="mode===m" @click="mode=m">{{ label }}</button>
      <span role="status">{{status}}</span><button v-if="failed" type="button" @click="serial++">Retry</button>
    </div>
    <CompareView :key="serial" :origin="origin" part="inline" base="" draft="" :bodies="[-1,-1]"
      :documents="{before,after}" v-model:mode="mode" @state="state"/>
    <p>Drag to orbit · scroll to zoom · focus the view and press Space to flip. The overlay compares visible shapes, not manufacturing tolerances.</p>
  </section>
</template>
<style scoped>
.viewer{min-width:0;display:flex;flex-direction:column;height:clamp(330px,54vh,660px);border-radius:12px;overflow:hidden;border:1px solid var(--border)}
.bar{display:flex;flex-wrap:wrap;padding:9px;gap:6px;align-items:center}
button{cursor:pointer;color:inherit;background:var(--surface);border:1px solid var(--border);padding:6px 10px;border-radius:7px;font:inherit}
button[aria-pressed=true]{color:white;background:#4055bd}
span,p{font-size:12px;color:var(--fg-muted)}p{margin:8px 12px}span{margin-left:5px}
</style>
