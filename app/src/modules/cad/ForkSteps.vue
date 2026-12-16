<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { gh, type Pull } from './GitApi';
import { cadFile, short } from './repository';
const props=defineProps<{project:string;login:string;name:string;document:string;existing:boolean;
  base:string;title:string;description:string;allowed:boolean;busy:boolean}>();
const emit=defineEmits<{published:[pull:Pull]; working:[value:boolean]}>();
const repo=computed(()=> 'project-'+props.project);
const file=computed(()=> cadFile(props.project, props.name));
const fork=computed(()=> 'https://github.com/'+props.login+'/'+repo.value);
const edit=computed(()=>fork.value+(props.existing?'/edit/main/'+file.value:'/new/main?filename='+encodeURIComponent(file.value)));
const branch=ref('cad/'+props.name+'-'+props.base.slice(0,7)), head=ref('');
const message=ref(''), copied=ref(''), manual=ref(false);
watch(()=>[branch.value,props.login,props.document,props.base],()=>{head.value='';message.value='';copied.value='';});
async function copy(which:'branch'|'document'){
  copied.value='';manual.value=false;
  try{await navigator.clipboard.writeText(which==='branch'?branch.value:props.document);copied.value=which;}
  catch{manual.value=true;}
}
async function verify(submit=false) {
  if(props.busy || !props.allowed || (submit && !head.value))return;
  const args={branch:branch.value,base_sha:props.base,document:props.document,name:props.name,confirmLogin:props.login};
  if(submit && !confirm('Open a public pull request as @'+props.login+' from '+branch.value+' at '+short(head.value)+
    ' to Arrow-air/'+repo.value+' for '+file.value+'? Your title and description will be public. Nothing is merged.'))return;
  message.value='';emit('working',true);
  try{
    if(submit){
      const pr=await gh<Pull>(props.project,'submit-fork',{...args,title:props.title,body:props.description,expected_head:head.value});
      emit('published',pr);
    }else{
      head.value='';
      const v=await gh<{head_sha:string}>(props.project,'verify-fork',args);
      head.value=v.head_sha;
    }
  }catch(e){head.value='';message.value=(e as Error).message;}
  finally{emit('working',false);}
}
</script>
<template>
  <section class="handoff" aria-label="Share from your GitHub fork">
    <h3>Publish from your own copy</h3>
    <p>Arrow can check a public branch, but cannot write to your fork. You’ll make one commit on GitHub. <b>That copy is public, even before you open a PR.</b></p>
    <ol>
      <li><a :href="'https://github.com/Arrow-air/'+repo+'/fork'" target="_blank" rel="noopener noreferrer">Create your fork ↗</a>
        as @{{ login }} with the default name, or <a :href="fork" target="_blank" rel="noopener noreferrer">open your fork ↗</a> and choose <b>Sync fork</b> if it’s behind.</li>
      <li><button type="button" @click="copy('document')">{{copied==='document'?'Design copied':'Copy design'}}</button>
        then <a :href="edit" target="_blank" rel="noopener noreferrer">open the file editor ↗</a>. Replace the entire file with the copied text. Check the path: <code>{{file}}</code>.
        <textarea v-if="manual" readonly rows="3" aria-label="Copy design manually" :value="document" @focus="($event.target as HTMLTextAreaElement).select()"/>
      </li>
      <li>Choose <b>Commit changes</b> → <b>Create a new branch</b>. Use this branch name, not main. Commit once, then return here instead of opening a PR on GitHub.
        <div class="row"><label>Branch on your fork<input v-model.trim="branch" :disabled="busy" maxlength="110" spellcheck="false"></label>
          <button type="button" @click="copy('branch')">{{copied==='branch'?'Name copied':'Copy branch name'}}</button></div>
      </li>
    </ol>
    <p v-if="message" role="alert">{{message}}</p>
    <div class="row">
      <button v-if="!head" type="button" :disabled="busy || !allowed || !branch" class="primary" @click="verify()">Check my branch</button>
      <template v-else>
        <span role="status">Verified · {{short(head)}} matches your draft.</span>
        <button type="button" class="primary" :disabled="busy || !allowed" @click="verify(true)">Open public PR</button>
      </template>
    </div>
    <p v-if="!allowed">Check the title, description and starting revision above before continuing.</p>
  </section>
</template>
<style scoped>
.handoff{border-top:1px solid var(--border);padding-top:14px;overflow-wrap:anywhere;line-height:1.6}
h3,p,ol{margin:0 0 9px}ol{padding-left:22px}li{margin:8px 0}
p{font-size:13px;color:var(--fg-muted)}a{color:var(--accent-text);text-decoration:underline}
.row{display:flex;align-items:end;gap:9px;flex-wrap:wrap;margin-top:7px}
label{flex:1;min-width:min(100%,240px)}input,textarea{display:block;width:100%;font-family:var(--font-mono)}
button,input,textarea{border:1px solid var(--border);padding:7px 10px;background:var(--surface);border-radius:8px;font-size:13px;color:inherit}
button{cursor:pointer}button.primary{background:#4055bd;color:white}button:disabled{opacity:.55;cursor:wait}p[role=alert]{color:var(--red-11)}
</style>
