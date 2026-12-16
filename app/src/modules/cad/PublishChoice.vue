<script setup lang="ts">
import { computed, ref, watch, onBeforeUnmount } from 'vue';
import { session, requireSignIn } from '../../lib/session';
import { gh, type Pull } from './GitApi';
import ForkSteps from './ForkSteps.vue';
import { cadFile } from './repository';
interface Options {
  pilot?:boolean; checkRequired?:boolean; managed:'ready'|'sign-in'|'disabled'|'restricted'; credit:string|null; repo:string; login:string|null;
  personal:{state:'ready'|'install'|'create'|'connect'|'conflict'|'unavailable'|'restricted';link?:string;repo?:string}
}
const props=defineProps<{project:string;login:string|null;name:string;file?:string;document:string;existing:boolean;
  base:string;title:string;description:string;allowed:boolean;busy:boolean}>();
const emit=defineEmits<{published:[pull:Pull];working:[value:boolean];connect:[]}>();
const mode=ref<'managed'|'personal'>('managed'), opts=ref<Options>(), loading=ref(false);
const notice=ref(''),manual=ref(false);
const managed=computed(()=>mode.value==='managed');
const repo=computed(()=>managed.value?opts.value?.repo:opts.value?.personal.repo);
const author=computed(()=>managed.value?opts.value?.credit:props.login);
const ready=computed(()=>!!repo.value&&!!author.value&&
  (managed.value?opts.value?.managed==='ready':opts.value?.personal.state==='ready'&&props.login===opts.value?.login));
const blocked=computed(()=>props.busy||loading.value);
// The path GitHub listed for this section; Caribou's moved from cad/ to pt1.5/cad/.
const nameOfFile=computed(()=>props.file || cadFile(props.project, props.name));
interface Report {version:string; bodies:number; features:number; warnings:number; until:number; volume_mm3:number; sha256:string}
const report=ref<Report>(),checking=ref(false);
const mustCheck=computed(()=>props.project==='caribou'||!!opts.value?.checkRequired);
let seq=0,epoch=0,expiry=0;
function reset(){
  epoch++;clearTimeout(expiry);report.value=undefined;
}
watch(()=>[props.document,props.base,props.name,props.project,author.value,repo.value,mode.value,session.userId],reset);
onBeforeUnmount(reset);
function proposal(publish:boolean){
  return {mode:mode.value,name:props.name,document:props.document,
    base_sha:props.base,title:props.title,body:props.description,
    confirm:{public:publish,mode:mode.value,project:props.project,base:props.base,name:props.name,credit:author.value,repo:repo.value}};
}
async function check(){
  if(!ready.value||blocked.value||!props.allowed||checking.value)return;
  reset();const ticket=epoch;
  checking.value=true;notice.value='';emit('working',true);
  try{
    const r=await gh<Report>(props.project,'check',proposal(false));
    if(ticket!==epoch)return;
    report.value=r;
    expiry=window.setTimeout(reset,Math.min(900000,Math.max(0,r.until-Date.now())));
  }catch(err){notice.value=(err as Error).message+' Nothing was published. Your local draft is still here.'}
  finally{checking.value=false;emit('working',false)}
}
async function refresh(){
  const id=++seq;
  notice.value='';loading.value=true;opts.value=undefined;
  try{
    const data=await gh<Options>(props.project,'publish-options');
    if(seq===id)opts.value=data;
  }catch{if(seq===id)notice.value='Could not verify publishing access. Your draft is still here.'}
  finally{if(seq===id)loading.value=false}
}
watch(()=>[props.login,props.project,session.userId,session.member?.user_id],refresh,{immediate:true});
watch(mode,()=>{notice.value='';manual.value=false});
async function submit(){
  if(!ready.value||blocked.value||!props.allowed)return;
  if(mustCheck.value&&(!report.value||report.value.until<=Date.now())){reset();return;}
  const who=managed.value?'Arrow Shared CAD bot, crediting '+author.value:'@'+author.value;
  if(!confirm('Open a public pull request as '+who+'?\n\n'+props.title+'\n'+nameOfFile.value+'\n'+repo.value+' → Arrow-air/project-'+props.project+' (main @ '+props.base.slice(0,8)+')\n\nYour design, title, description and credit will be public. Nothing is merged.'))return;
  notice.value='';emit('working',true);
  try{
    const pr=await gh<Pull>(props.project,'publish',proposal(true));
    emit('published',pr);
  }catch(err){reset();notice.value=(err as Error).message+' Your draft is still here. Check GitHub before retrying.'}
  finally{emit('working',false)}
}
</script>
<template>
  <article class="box publish" aria-label="Submit for review">
    <h3>Submit for review</h3>
    <p v-if="opts?.pilot"><b>Contributor pilot.</b> Only invited accounts can submit. Everyone can keep local drafts and download a copy.</p>
    <p>Choose who opens the pull request. A maintainer decides whether to merge it.</p>
    <fieldset :disabled="blocked">
      <legend>Publish with</legend>
      <label><input v-model="mode" type="radio" value="managed"> Submit through Arrow</label>
      <label><input v-model="mode" type="radio" value="personal"> My GitHub fork</label>
    </fieldset>
    <p v-if="loading" role="status">Checking access…</p>
    <template v-else-if="opts">
      <template v-if="managed">
        <p v-if="opts.managed==='ready'">No personal fork needed. The Arrow Shared CAD bot will publish from <code>{{opts.repo}}</code> and credit <strong>{{opts.credit}}</strong>.</p>
        <p v-else-if="opts.managed==='sign-in'">Sign in to Arrow to submit without a GitHub account. <button type="button" @click="requireSignIn">Sign in to Arrow</button></p>
        <p v-else-if="opts.managed==='restricted'">This Arrow account is not in the pilot. Download your draft to share it.</p>
        <p v-else>Arrow submissions are not enabled here. Choose My GitHub fork instead.</p>
      </template>
      <template v-else>
        <p v-if="!login">Sign in to publish under your GitHub name. <button type="button" :disabled="blocked" @click="emit('connect')">Connect GitHub</button></p>
        <p v-else-if="ready">Publish as <strong>@{{login}}</strong> from <code>{{repo}}</code>. Arrow creates the branch and commit for you.</p>
        <template v-else-if="['create','install'].includes(opts.personal.state)">
          <p>Set this up once for this project. Keep your draft open here.</p>
          <ol>
            <li v-if="opts.personal.state==='create'"><a :href="'https://github.com/Arrow-air/project-'+project+'/fork'" target="_blank" rel="noopener noreferrer">Create your public fork ↗</a> under @{{login}} with the default name.</li>
            <li><a :href="opts.personal.link||'https://github.com/apps/arrow-shared-cad/installations/new'" target="_blank" rel="noopener noreferrer">Grant access on GitHub ↗</a>. Choose <b>Only select repositories</b> and select <code>{{login}}/project-{{project}}</code>. Then check access below.</li>
          </ol>
        </template>
        <p v-else-if="opts.personal.state==='conflict'">The repository under your account is not a public fork of this project. Nothing will be overwritten.</p>
        <p v-else-if="opts.personal.state==='restricted'">This GitHub account is not in the pilot. Download your draft to share it.</p>
        <p v-else>Cannot verify this fork. Reconnect GitHub or choose Submit through Arrow.</p>
      </template>
      <template v-if="ready">
        <p><b>Public on GitHub:</b> the design, title, description and contributor credit. Only <code>{{nameOfFile}}</code> will change.</p>
        <template v-if="mustCheck && !report">
          <p>Check geometry sends the model to Arrow for a temporary SolidCraft rebuild. No title, notes, branch or PR are published. You’ll confirm separately before sharing.</p>
          <button type="button" class="primary" :disabled="blocked||!allowed||checking" @click="check">{{checking?'Rebuilding solids…':'Check geometry'}}</button>
        </template>
        <template v-else>
          <p v-if="report" role="status">SolidCraft {{ report.version }} rebuilt {{report.features}} features and {{report.bodies}} closed solids.
            <span v-if="report.warnings">{{report.warnings}} timeline warning(s). Inspect the model before sharing.</span>
            This does not check fit or safety. Valid for 15 minutes.</p>
          <button type="button" class="primary" :disabled="blocked||!allowed" @click="submit">Open public PR</button>
        </template>
        <p v-if="!allowed">Check the title, draft changes, description and starting revision above.</p>
      </template>
    </template>
    <p v-if="notice" role="alert">{{notice}}</p>
    <button v-if="!loading&&(!ready||notice)" type="button" :disabled="blocked" @click="refresh">Check access</button>
    <template v-if="project!=='caribou' && !managed && login">
      <button type="button" class="manual" :disabled="blocked" :aria-expanded="manual" @click="manual=!manual">{{manual?'Hide manual steps':'Already committed your branch?'}}</button>
      <ForkSteps v-if="manual" v-bind="props" :login="login" @working="emit('working',$event)" @published="emit('published',$event)"/>
    </template>
  </article>
</template>
<style scoped>
.publish{overflow-wrap:anywhere;min-width:0}fieldset{display:flex;gap:10px;flex-wrap:wrap;border:0;padding:0;margin:12px 0}
legend{font-size:12px;margin-bottom:5px}label{display:flex;align-items:center;gap:6px;cursor:pointer;border:1px solid var(--border);border-radius:8px;padding:10px}
label:has(input:checked){background:var(--indigo-a3);border-color:#6571cb}input{width:16px;height:16px;accent-color:#455acb}
p,li{font-size:14px;line-height:1.55}button{margin:4px 8px 4px 0}button.manual{display:block;margin-top:14px;font-size:12px}
[role=alert]{color:var(--red-11,#cd5348)}
</style>
