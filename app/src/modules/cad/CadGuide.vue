<script setup lang="ts">
import { computed, ref } from 'vue';
const props = defineProps<{ mode:'start'|'draft'|'review'|'private'; draftOnly?:boolean; canPractice?:boolean; ready?:boolean }>();
defineEmits<{ practice:[] }>();
const key = 'arrow.cad.help.1.' + props.mode;
function visible() {
  try { return localStorage.getItem(key)!=='closed'; } catch { return true; }
}
const open = ref(visible());
function toggle(){
  open.value = !open.value;
  try { if(open.value) localStorage.removeItem(key); else localStorage.setItem(key,'closed'); } catch { /* optional preference */ }
}
const entries = computed(()=>({
  start: props.draftOnly ? [
    ['Choose a section','Select a part or section. Choose Edit a copy in the browser or Download .sc for SolidCraft desktop.'],
    ['Save privately','Finish your sketch, describe your edit and choose Review draft. From desktop use Import desktop changes.'],
    ['Share your file','Drafts stay in this browser. Download the draft .sc to send to a maintainer. Publishing is off here.']
  ] : [
    ['Make a copy','Select a part or design, then choose Edit a copy. The original stays unchanged.'],
    ['Review your edit','Choose Review draft. Check the dimensions and explain what changed and why.'],
    ['Ask for review','Invited contributors can check geometry and open a public pull request (PR). Otherwise, download your draft to share it.']
  ],
  draft: props.draftOnly ? [
    ['Check your edit','Review the summary. Use the 3D comparison to see where the shapes changed.'],
    ['Keep working','Choose Keep editing to continue in this browser. There is one local draft per project.'],
    ['Share a copy','Download draft .sc and send it to a maintainer. Saving here did not create a branch or pull request.']
  ] : [
    ['Check your draft','Check the model and the list of changes. Keep editing if anything looks wrong.'],
    ['Explain why','Use a short title. Say what problem you solved and how you checked the fit.'],
    ['Share intentionally','In the pilot, choose Arrow or your fork, check geometry, then confirm a public PR. Otherwise, download a copy to share.']
  ],
  review: [
    ['Inspect the change','Check the title, changed parameters and features. The summary is not a fit or safety check.'],
    ['Compare in 3D','For edits, switch Before, After and Overlay. Drag to orbit and use the wheel to zoom.'],
    ['Give feedback',props.draftOnly?'Read checks and comments here. Follow the GitHub link to discuss the change.':'Review the latest version before you post. An approval is not a merge.']
  ],
  private: [
    ['Choose a section','Try Landing gear or Frame. The full assembly is for viewing. Add features over the fixed imports.'],
    ['Save your draft','Save draft keeps a private copy for this browser. Review changes opens Before, After and Overlay.'],
    ['Invite feedback','Create local proposal shares a snapshot with invited reviewers only. Proposals also lists AI changes. Nothing goes to GitHub.']
  ]
})[props.mode]);
</script>
<template>
  <section class="guide" :class="{compact:mode==='private',open}" aria-label="CAD quick start">
    <div class="guide-bar">
      <strong v-if="open">{{ mode==='private'?'Caribou · private review':mode==='review'?'Review a proposal':mode==='draft'?'Before you share':'Your first CAD change' }}</strong>
      <button type="button" :aria-expanded="open" @click="toggle">{{open?'Hide guide':'How it works'}}</button>
    </div>
    <ol v-if="open">
      <li v-for="([heading,description],i) in entries" :key="heading">
        <span aria-hidden="true">{{ i+1 }}</span><div><b>{{ heading }}</b><p>{{ description }}</p></div>
      </li>
    </ol>
    <div v-if="canPractice && open" class="action">
      <button type="button" class="primary" :disabled="!ready" @click="$emit('practice')">Practice on a sample plate →</button>
      <span>Nothing is posted. Practice stays in this tab.</span>
    </div>
    <details v-if="open"><summary>Working with an AI agent?</summary>
      <p v-if="mode==='private'">With the Caribou agent connected, ask: “Inspect landing gear and measure the original. Work in your own draft, verify the result and propose it for private review. Don’t publish.” Open Proposals to compare the snapshot and leave notes.</p>
      <p v-else>Use the Arrow CAD MCP tools with your agent. Try: “List the designs, read the current revision, and show me one proposed edit. Wait for my approval before publishing.” Review an agent’s PR here by number, just like a human’s. Never paste a token into a prompt.</p>
    </details>
  </section>
</template>
<style scoped>
.guide{font-size:13px;line-height:1.45;min-width:0;margin-bottom:16px;color:var(--fg)}
.guide.open{padding:16px 18px;border:1px solid var(--border);border-radius:14px;background:linear-gradient(115deg,var(--indigo-a3),transparent 80%)}
.guide-bar,.action,li{display:flex;align-items:center;gap:10px}
.guide-bar{justify-content:space-between}
strong{font-size:16px;letter-spacing:-.02em}
ol{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));list-style:none;padding:0;gap:16px;margin:15px 0 10px}
li{align-items:start;gap:8px;min-width:0}li>span{font:600 12px/23px var(--font-mono,monospace);flex:0 0 23px;text-align:center;border-radius:50%;color:var(--accent-text);background:var(--indigo-a3)}
p,.action span{color:var(--fg-2,var(--fg));font-size:13px;margin:2px 0 0}
button,summary{font:inherit;color:var(--accent-text);cursor:pointer}button{padding:5px 9px;background:var(--surface);border:1px solid var(--border);border-radius:7px}
button:hover{border-color:var(--accent-text)}button.primary{color:white;background:#4055bd;border-color:#4055bd;padding:9px 13px;font-weight:600}button:disabled{opacity:.5;cursor:wait}
.action{flex-wrap:wrap;margin:14px 0 10px}summary{font-size:12px;width:fit-content}details p{max-width:82ch;margin:6px 0 0}
.compact{margin:0;flex:none;padding:5px 12px}.compact.open{max-height:min(32vh,220px);overflow:auto;flex-shrink:0;margin:0 10px 5px;padding:10px 12px}.compact ol{margin:8px 0}
@media(max-width:800px){ol{grid-template-columns:1fr;gap:10px}.guide.open{padding:13px}.guide-bar{flex-wrap:wrap}strong{font-size:15px}.compact.open{max-height:23vh}}
</style>
