<script setup lang="ts">
import { computed, ref, watch, nextTick, onBeforeUnmount, onMounted } from 'vue';
import { useRoute, onBeforeRouteLeave, onBeforeRouteUpdate } from 'vue-router';
import PublishChoice from './PublishChoice.vue';
import ForkSteps from './ForkSteps.vue';
import CadGuide from './CadGuide.vue';
import { clearDisplays } from './CompareLoader';
import DesignCompare from './DesignCompare.vue';
import Editor from './Editor.vue';
import AssemblyView from './AssemblyView.vue';
import { isSection, sections as pt15, type AssemblyContext, type AssemblyViewSource } from './assembly';
import { parts } from './DesktopFile';
import GitChangeSummary from './GitChangeSummary.vue';
import GitPullStatus from './GitPullStatus.vue';
import { gh, type Index, type Pull, type Review } from './GitApi';
import { downloadDesktop, importDesktop } from './DesktopTransfer';
import { DraftConflict, draftToReopen, rememberOpen, rememberedOpen, type Clash, type Content, type Listed, type Where } from './GitDraft';
import { useDrafts } from './useDrafts';
import DraftList from './DraftList.vue';
import { markdown, summarize } from './GitSummary';
import { cadFile, cadFolder, downloadJson, parseDesign, short } from './repository';
import { remote } from '../../lib/backend';
import { requireSignIn } from '../../lib/session';
import Icon from '../../frame/Icon.vue';

// Drafts, one per section: privately on the person's Arrow account while signed in, else in this
// browser (GitDraft.ts, useDrafts.ts), through reloads and GitHub sign-in. Publishing, comments
// and reviews each need an explicit, confirmed click.
interface Draft { repo:string; name:string; before:string|null; document:string; title:string; body:string; base_sha:string; summary:boolean }
interface Frame { viewer?:AssemblyViewSource; solo?:boolean; practice?:boolean; name:string; text:string; mode:'create'|'edit'|'preview'; sample?:boolean; base?:string; pair?:{before:string;after:string} }
type Base = {state:'movable'|'conflict'; main:string; reason:string};

const route=useRoute();
const project=String(route.params.project);
const caribou = project === 'caribou';
const candidate = ref(false);
const sections:Record<string,string>=Object.fromEntries(pt15.map(s=>[s.key,s.label]));
const pendingSha = import.meta.env.VITE_CAD_REVIEW_SHA;
const auth=ref<{configured:boolean;login:string|null;personalFork?:boolean;dual?:boolean;pilot?:boolean;reviewer?:boolean}>();
const index=ref<Index>();
const review=ref<Review>();
const draft=ref<Draft>();
const saved=ref<'saved'|'memory'|''>(''), savedAt=ref(0), restored=ref(false);
// Where the open draft is kept; storeNote says why it's in this browser, or why it isn't saved.
const book=useDrafts(project), drafts=book.desk;
const where=computed<Where>(()=>drafts.open?.where ?? (book.state.user ? 'account' : 'browser'));
const storeNote=ref('');
const base=ref<Base>();
const published=ref<Pull>();
const frame=ref<Frame>();
const publishedSections=computed(()=>caribou
  ? pt15.filter(s=>index.value?.designs.some(d=>d.name===s.key)).map(s=>s.key) : []);
const context=computed<AssemblyContext|undefined>(()=>{
  const f=frame.value;
  if(!publishedSections.value.includes('frame') || !publishedSections.value.includes('mounts-and-guides') || route.query.pr || !f?.base || f.solo || f.practice || !isSection(f.name))return;
  return {name:f.name,sha:f.base,read:readSection};
});
const editorOrigin=new URL(import.meta.env.VITE_CAD_ORIGIN || 'https://cad-editor.arrowair.com').origin;
const inspected=ref('');
const exercise=ref<{before:string;after:string}>(), sampleBase=ref('');
const exerciseVersion=ref(0), draftVersion=ref(0);
const compare=ref(false), restoredDraftChecked=ref(false);
const desktopInput=ref<HTMLInputElement>(),draftStatus=ref<HTMLElement>();
const transfer=ref(''), desktopHint=ref(''), desktopError=ref('');
const canCopy=computed(()=>caribou && !!frame.value?.base && !draft.value && !route.query.pr && restoredDraftChecked.value);
function keepPreview(){
  if(canCopy.value && frame.value?.mode==='preview')frame.value.mode='edit';
}
function practice(){
  if(busy.value || draft.value || frame.value || !restoredDraftChecked.value)return;
  sampleBase.value='';
  frame.value={practice:true,name:'Practice plate',text:'',mode:'create',sample:true};
}
function finishPractice(){exercise.value=undefined;sampleBase.value='';}

const error=ref(''), working=ref(false), loading=ref(false), name=ref(''), pr=ref('');
const busy=computed(()=>working.value || loading.value);
// The landing gear can be proposed once it is on main (Caribou #79); until then its drafts stay local.
const gearUnpublished=computed(()=>draft.value?.name==='landing-gear' && !index.value?.designs.some(d=>d.name==='landing-gear'));
const draftOnly=computed(()=>gearUnpublished.value || !!index.value?.staleAt || candidate.value || !!auth.value?.reviewer || !(auth.value?.configured || auth.value?.dual));
const conflict=ref(false);
let loadId=0;
let leaving=false;
const validName=computed(()=>/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name.value) &&
  !index.value?.designs.some(d=>d.name===name.value) && !book.state.listed.some(d=>d.name===name.value));
// Where GitHub lists the section on main, else where a new design goes.
const path=(n:string)=>index.value?.designs.find(d=>d.name===n)?.path ?? cadFile(project,n);
const url=(number?:number)=>({path:route.path,query:{pr:number}});
const notice=computed(()=>{
  try { return draft.value ? markdown(summarize(draft.value.before,draft.value.document),{path:path(draft.value.name),base:draft.value.base_sha}) : ''; }
  catch { return ''; }
});
const description=computed(()=>!draft.value ? '' : draft.value.summary && notice.value ?
  (draft.value.body.trim() ? draft.value.body.trim()+'\n\n' : '')+notice.value : draft.value.body);
const editor=computed(()=>{
  if(!frame.value)return;
  const {base:_,solo:__,...props}=frame.value;
  return props;
});
const publishable=computed(()=>!!index.value && !draftOnly.value && !auth.value?.reviewer && !conflict.value && saved.value==='saved' && !!draft.value && (!!auth.value?.login||!!auth.value?.dual) && !base.value && !!draft.value.title &&
  draft.value.document!==draft.value.before && description.value.length<=20000);

async function run(fn:()=>Promise<void>){
  if(busy.value)return;
  error.value='';working.value=true;
  try {await fn();}catch(e){error.value=e instanceof Error?e.message:String(e);}
  finally{working.value=false;}
}
// Serialize snapshots: an older autosave must never win against a sign-in flush.
let timer=0, generation=0;
let writes=Promise.resolve();
function stale(){
  conflict.value=true;
  saved.value='memory';
}
async function checkOtherTab(){
  const open=drafts.open;
  if(!draft.value || !open || saved.value!=='saved'||working.value)return;
  try {
    const current=await drafts.current();
    if(open===drafts.open && saved.value==='saved' && !working.value && !current)stale();
  }catch { /* A failed check cannot authorize a write. */ }
}
function reopenSaved(){
  if(!confirm('Reopen the saved draft? Unsaved changes in this tab will be lost. Download this copy first.'))return;
  leaving=true;location.reload();
}
const snapshotOf=(d:Draft):Content=>({project,repo:d.repo,name:d.name,base_sha:d.base_sha,before:d.before,
  document:d.document,title:d.title,body:d.body,summary:d.summary});
async function persist(check=false){
  clearTimeout(timer);timer=0;
  const d=draft.value;
  if(!d || conflict.value)return;
  const ticket=++generation;
  const snapshot=snapshotOf(d);
  let ok=false, at=0, note='';
  writes=writes.then(async()=>{
    if(conflict.value)return;
    try {
      const result=await drafts.save(snapshot);
      ok=true;at=result.saved_at;note=result.note;
      if(check && !(await drafts.current()))throw new DraftConflict();
    }catch(e){
      ok=false;
      if(e instanceof DraftConflict)stale();
      else note=e instanceof Error?e.message:'';
    }
  });
  await writes;
  if(ticket!==generation || draft.value!==d)return;
  saved.value=ok?'saved':'memory';
  storeNote.value=note;
  if(ok){savedAt.value=at||Date.now();rememberOpen(project,{where:where.value,name:d.name});}
}
watch(()=>draft.value && [draft.value,draft.value.title,draft.value.body,draft.value.summary],(now,old)=>{
  if(!now||!old||now[0]!==old[0]||conflict.value)return;
  saved.value=''; generation++;
  // The shell can remount immediately at a responsive breakpoint. Start a
  // save on the first input and coalesce subsequent keystrokes behind it.
  if(!timer){void persist();timer=window.setTimeout(()=>{timer=0;if(saved.value!=='saved')void persist()},180);}
  else{clearTimeout(timer);timer=window.setTimeout(()=>{timer=0;void persist()},180);}
},{flush:'sync'});
// Main moved since the draft started: safe to move only if this design is byte-identical there.
async function checkBase(){
  const d=draft.value, i=index.value;
  base.value=undefined;
  if(!d||!i||d.base_sha===i.base_sha)return;
  const exists=i.designs.some(x=>x.name===d.name);
  let reason='';
  if(d.before===null && exists) reason='A design named '+d.name+' now exists on main.';
  else if(d.before!==null && !exists) reason=path(d.name)+' is no longer on main.';
  else if(d.before!==null) {
    const {document}=await gh<{document:string}>(project,'read',{name:d.name,sha:i.base_sha});
    if(document!==d.before) reason=path(d.name)+' changed on main since your draft started.';
  }
  if(draft.value!==d || index.value!==i)return;
  base.value={state:reason?'conflict':'movable',main:i.base_sha,reason};
}
function rebase(){
  if(!draft.value||base.value?.state!=='movable')return;
  draft.value.base_sha=base.value.main;base.value=undefined;void persist();
}
// Reads can overlap (back/forward, fast PR changes). Only the newest route
// may render, set inspection state, report an error or finish loading.
async function load(){
  if(working.value)return;
  const ticket=++loadId, requested=route.query.pr;
  const obsolete=()=>ticket!==loadId || route.query.pr!==requested;
  loading.value=true;error.value='';inspected.value='';
  compare.value=false;review.value=undefined;published.value=undefined;
  try {
    const session=await gh<typeof auth.value>(project,'session');
    if(obsolete())return;
    auth.value=session;
    if(requested){
      const number=Number(requested);
      if(!Number.isSafeInteger(number)||number<=0)throw Error('Enter a valid PR number.');
      const r=await gh<Review>(project,'review',{number});
      if(obsolete())return;
      if(r.number!==number)throw Error('Wrong pull request returned. Refresh the page.');
      parseDesign(r.after);
      if(r.before)parseDesign(r.before);
      review.value=r;
    }else {
      const listing=await gh<Index>(project,'list');
      if(obsolete())return;
      candidate.value=caribou && !listing.designs.length && /^[a-f0-9]{40}$/.test(pendingSha || '');
      if(candidate.value) {
        listing.base_sha=pendingSha;
        listing.designs=Object.keys(sections).filter(name=>name!=='landing-gear').map(name=>({ name, path:path(name) }));
      }
      index.value=listing;
      await checkBase();
    }
  }catch(e){if(!obsolete())error.value=e instanceof Error?e.message:String(e);}
  finally{if(ticket===loadId)loading.value=false;}
}
function connect(){
  void run(async()=>{
    if(auth.value?.login){
      if (draft.value){await persist(true);if(saved.value!=='saved')throw Error('Save a copy before disconnecting.');}
      await gh(project,'disconnect');clearDisplays();sources.clear();auth.value.login=null;
      if(auth.value.personalFork)location.reload();
      return;
    }
    if(draft.value){
      await persist(true);
      if(saved.value!=='saved')throw Error('Could not verify this saved draft. Download it before leaving or enable browser storage and try again.');
    }
    const {url}=await gh<{url:string}>(project,'connect',{return:route.fullPath});
    if(new URL(url).origin!=='https://github.com')throw Error('Invalid login URL');
    leaving=true;
    location.assign(url);
  });
}
function openAssembly(){
  if(!index.value || !publishedSections.value.length || busy.value || frame.value || draft.value || !restoredDraftChecked.value)return;
  // Pin the whole published model, independent of isolation or selection in the quick view.
  frame.value={name:'Caribou PT1.5',text:'',mode:'preview',
    viewer:{sha:index.value.base_sha,names:publishedSections.value,read:readSection}};
}
function edit(slug:string,preview:boolean) {
  // A section with a saved draft already: carry on with that draft rather than start a second one.
  const mine=preview ? undefined : book.state.listed.find(d=>d.name===slug);
  if(mine){
    void run(async()=>{
      if(!(await openStored(mine))){await book.refresh();throw Error(gone);}
      frame.value={mode:'create',text:draft.value!.document,name:slug,base:draft.value!.base_sha};
      void checkBase().catch(()=>{});
    });
    return;
  }
  void run(async()=>{
    const sha=index.value!.base_sha;
    const document=caribou ? await readSection(slug,sha) : await readAt(slug,sha);
    parseDesign(document);
    frame.value={name:slug,text:document,mode:preview?'preview':'edit',base:sha};
  });
}
async function desktopTask(label:string,fn:()=>Promise<void>){
  if(busy.value)return;
  working.value=true;transfer.value=label;desktopHint.value='';desktopError.value='';error.value='';
  try {await fn();}
  catch(e){desktopError.value=e instanceof Error?e.message:'Transfer failed. Keep your original file and try again.';}
  finally{working.value=false;transfer.value='';}
}
async function readAt(name:string,sha:string) {
  const data=await gh<{document:string;sha:string}>(project,'read',{name,sha});
  if(data.sha!==sha)throw Error('This section changed. Refresh and try again.');
  return data.document;
}
// Coalesce the viewer, desktop and editor reads for the same immutable source.
// Only published sections are eligible. No draft text is stored here.
const sources=new Map<string,Promise<string>>();
async function readSection(name:string,sha:string) {
  if(!caribou || !isSection(name) || !/^[a-f0-9]{40}$/.test(sha))throw Error('Choose a Caribou section.');
  const key=sha+':'+name;
  let source=sources.get(key);
  if(!source){
    source=readAt(name,sha).then(text=>{
      if(JSON.parse(text)?.features?.[0]?.step_blob!=='blobs/'+parts[name].hash+'.step')
        throw Error('Unexpected Caribou geometry. Refresh and try again.');
      return text;
    });
    sources.set(key,source);
    while(sources.size>4)sources.delete(sources.keys().next().value!);
    source.catch(()=>{if(sources.get(key)===source)sources.delete(key);});
  }
  return source;
}
function download(name:string){
  const current=draft.value;
  const sha=current?.base_sha||index.value!.base_sha;
  void desktopTask('Preparing '+sections[name]+'…',async()=>{
    await downloadDesktop(name,current?.document || await readSection(name,sha),sha);
    desktopHint.value=current ? 'Open the .sc copy in SolidCraft. Your browser draft is unchanged.' :
      'Download started. In SolidCraft, choose File → Open, add a feature and save. Return here to import the edited .sc file.';
  });
}
function bringBack(event:Event){
  const el=event.target as HTMLInputElement;
  const file=el.files?.[0];el.value='';
  const listed=index.value;
  if(!file || !listed || draft.value || !restoredDraftChecked.value)return;
  void desktopTask('Checking your file on this device…',async()=>{
    const result=await importDesktop(file,name=>{
      if(!listed.designs.some(d=>d.name===name))throw Error('This section is not available in the current library. Keep the original file.');
      return readSection(name,listed.base_sha);
    });
    if(index.value!==listed || draft.value || route.query.pr)throw Error('The page changed. Choose your file again.');
    if(book.state.listed.some(x=>x.name===result.name))
      throw Error('You already have a '+sections[result.name]+' draft. Open it from Your drafts, or discard it, then import again.');
    const d={...result,repo:listed.repo,base_sha:listed.base_sha,title:'Update '+sections[result.name],body:'',summary:true};
    await writes;
    const added=await drafts.add({project,...d});
    draftVersion.value++;saved.value='saved';savedAt.value=added.saved_at;storeNote.value=added.note;restored.value=false;
    draft.value=d;rememberOpen(project,{where:added.where,name:d.name});void book.refresh();
    desktopHint.value='Desktop changes saved '+(added.where==='account'?'to your account':'in this browser')+
      '. Compare them below. Nothing has been published.';
    await nextTick();draftStatus.value?.focus();
  });
}
function create(sample:boolean,text='') {
  if(validName.value)frame.value={name:name.value,text,mode:'create',sample,base:index.value!.base_sha};
}
function upload(event:Event){
  const input=event.target as HTMLInputElement;
  const file=input.files?.[0];input.value='';
  if(file)void run(async()=>{
    if(file.size>8388608)throw Error('Use a standalone design up to 8 MiB.');
    const text=await file.text();parseDesign(text);create(false,text);
  });
}
async function stage(document:string,message:string){
  const f=frame.value!, d=draft.value;
  if(f.viewer)throw Error('Select a section to make a draft.');
  if(f.practice){
    if(!sampleBase.value)throw Error('Reopen the sample plate.');
    if(JSON.parse(document).params.find((p:{name:string})=>p.name==='width')?.expr==='80 mm')
      throw Error('Change the width and press Enter first.');
    exerciseVersion.value++;
    exercise.value={before:sampleBase.value,after:document};
    return;
  }
  compare.value=false;
  const next={name:f.name,document,repo:d?.repo||index.value?.repo||'Arrow-air/project-'+project,
    before:d ? d.before : f.mode==='edit'?f.text:null,
    base_sha:d?.base_sha||f.base||index.value!.base_sha,
    title:message||d?.title||(caribou?'Update '+sections[f.name]:'Add '+f.name),body:d?.body||'',summary:d?.summary??true};
  if(caribou && !d){
    await writes;
    const added=await drafts.add({project,...next});
    saved.value='saved';savedAt.value=added.saved_at;storeNote.value=added.note;
    rememberOpen(project,{where:added.where,name:next.name});void book.refresh();
  }
  draftVersion.value++;
  draft.value=next;
  restored.value=false;
  if(!caribou || d)await persist();
  await checkBase().catch(()=>{});
}
function preview(r:Review){
  if(r.before){compare.value=true;return;}
  frame.value={name:r.name,text:r.after,mode:'preview'};
}
async function publishedDraft(pr:Pull){
  clearTimeout(timer);generation++;await writes;
  published.value=pr;
  // Keep display data for the newly opened PR only in this tab, keyed by exact text.
  draft.value=undefined;name.value='';saved.value='';storeNote.value='';
  try { await drafts.drop(); }
  catch { error.value='PR opened. The saved draft changed or could not be cleared. Reopen the library to check it.'; }
  drafts.close();rememberOpen(project,null);void book.refresh();
}
function publish(){
  if(auth.value?.personalFork||auth.value?.dual)return;
  const d=draft.value, login=auth.value?.login;
  if(!d || !login || !publishable.value || !confirm('Publish as @'+login+'? This creates a public fork if needed, a branch and a pull request to '+
      d.repo+' for '+path(d.name)+' at '+short(d.base_sha)+'. Nothing is merged.'))return;
  void run(async()=>{
    const pr=await gh<Pull>(project,'propose',{name:d.name,base_sha:d.base_sha,document:d.document,
      title:d.title,body:description.value,confirmLogin:login});
    await publishedDraft(pr);
  });
}
async function discard(){
  if(busy.value || conflict.value || !confirm('Discard this draft? Download it first if you need a copy.'))return;
  working.value=true;
  clearTimeout(timer);timer=0;generation++;
  try{
    await writes;
    if(conflict.value)return;
    await drafts.drop();
    clearDisplays();draft.value=undefined;saved.value='';base.value=undefined;desktopHint.value='';desktopError.value='';storeNote.value='';
    rememberOpen(project,null);void book.refresh();
  }catch(e){
    if(e instanceof DraftConflict)stale();
    else error.value='Could not discard the saved draft. Your draft is still here.';
  }finally{working.value=false;}
}

// ---- Your drafts (DraftList.vue): one per section, opened one at a time ----
async function openStored(item:Listed){
  const d=await drafts.load(item).catch(()=>null);
  if(!d)return false;
  draft.value={repo:d.repo,name:d.name,before:d.before,document:d.document,title:d.title,body:d.body,base_sha:d.base_sha,summary:d.summary};
  saved.value='saved';savedAt.value=d.saved_at;restored.value=true;conflict.value=false;storeNote.value='';
  draftVersion.value++;compare.value=false;base.value=undefined;
  rememberOpen(project,{where:d.where,name:d.name});
  return true;
}
// Saves the open draft, then closes it. False when it isn't saved and the person keeps it open.
async function leaveDraft(){
  if(!draft.value)return true;
  if(saved.value!=='saved')await persist();
  if(saved.value!=='saved' && !confirm('Leave this unsaved draft? Download it first if you need a copy.'))return false;
  clearTimeout(timer);timer=0;generation++;await writes;
  drafts.close();clearDisplays();
  draft.value=undefined;saved.value='';base.value=undefined;conflict.value=false;storeNote.value='';desktopHint.value='';desktopError.value='';
  return true;
}
const gone='That draft changed or was discarded in another tab or on another device. Check Your drafts.';
function closeDraft(){
  void run(async()=>{if(await leaveDraft()){rememberOpen(project,null);await book.refresh();}});
}
function openListed(item:Listed){
  void run(async()=>{
    if(!(await leaveDraft()))return;
    if(!(await openStored(item))){await book.refresh();throw Error(gone);}
    await checkBase().catch(()=>{});
  });
}
function discardListed(item:Listed){
  if(busy.value || !confirm('Discard your '+(sections[item.name]||item.name)+' draft? Open it first to download a copy.'))return;
  void run(async()=>{
    try{await drafts.discard(item);}
    catch(e){throw e instanceof DraftConflict?Error(gone):e;}
    finally{await book.refresh();}
  });
}
// Moving or settling a clash starts from the open draft's latest text, with no save in flight.
async function settle(){if(saved.value!=='saved')await persist();clearTimeout(timer);timer=0;generation++;await writes;}
function moveDrafts(){
  void run(async()=>{
    await settle();
    await book.move();
    if(draft.value && drafts.open)rememberOpen(project,{where:drafts.open.where,name:draft.value.name});
  });
}
function keepClash(clash:Clash,keep:Where){
  void run(async()=>{
    await settle();
    // Both copies as they are now: the choice is between the copies, whatever changed in them since.
    await book.refresh();
    const now=book.state.clashes.find(c=>c.name===clash.name);
    if(!now)return;
    const wasOpen=!!draft.value && drafts.open?.key===now.browser.key;
    try{await book.keep(now,keep);}
    catch(e){await book.refresh();throw e instanceof DraftConflict?Error('One of the two drafts changed meanwhile. Check them and choose again.'):e;}
    // The open copy was discarded or replaced: open the one kept, now on the account.
    if(wasOpen && !drafts.open){
      clearDisplays();draft.value=undefined;saved.value='';
      const kept=book.state.listed.find(d=>d.where==='account' && d.name===now.name);
      if(kept && await openStored(kept))await checkBase().catch(()=>{});
    }else if(draft.value && drafts.open)rememberOpen(project,{where:drafts.open.where,name:draft.value.name});
  });
}
function retryAccount(){void run(()=>book.refresh());}
// Signed out, or another account signed in: an open account draft closes, and the list shows only
// what whoever is signed in now may see. Changes not yet on the account stay open, in this browser.
watch(()=>book.state.user,async()=>{
  if(draft.value && drafts.open?.where==='account'){
    clearTimeout(timer);timer=0;generation++;await writes;
    if(draft.value && saved.value!=='saved'){
      try{
        const kept=await drafts.rescue(snapshotOf(draft.value));
        conflict.value=false;saved.value='saved';savedAt.value=kept.saved_at;storeNote.value=kept.note;
        rememberOpen(project,{where:'browser',name:draft.value.name});
      }catch(e){error.value=e instanceof Error?e.message:String(e);}
    }else{
      drafts.close();clearDisplays();
      draft.value=undefined;saved.value='';base.value=undefined;conflict.value=false;storeNote.value='';
    }
  }
  await book.refresh();
});
// A saved draft stays saved (on the account or in this browser); only an unsaved one needs a warning.
const unsaved=()=>!!draft.value && saved.value!=='saved' && !leaving;
function warn(e:BeforeUnloadEvent){if(unsaved()){e.preventDefault();e.returnValue=true;}}
onBeforeRouteUpdate(()=>!working.value);
onBeforeRouteLeave(()=>!working.value && (!unsaved() || confirm('Leave and lose this unsaved draft? Download it first if you need a copy.')));
onMounted(async()=>{
  window.addEventListener('beforeunload',warn);
  window.addEventListener('focus',checkOtherTab);
  // Reopens the draft this tab had open (reload, GitHub sign-in), else the only one.
  await book.ready();
  if(book.state.browserError && !book.state.user)error.value='Browser storage unavailable. Download a copy before closing.';
  const reopen=draftToReopen(book.state.listed,rememberedOpen(project));
  const opened=!!reopen && !draft.value && await openStored(reopen);
  restoredDraftChecked.value=true;
  if(opened)await checkBase().catch(()=>{});
});
onBeforeUnmount(()=>{
  loadId++;window.removeEventListener('focus',checkOtherTab);
  window.removeEventListener('beforeunload',warn);clearTimeout(timer);
  if(draft.value && saved.value!=='saved')void persist();
});
watch(()=>route.query.pr,load,{immediate:true});
</script>

<template>
  <section class="cad">
    <header>
      <div class="row">
        <RouterLink class="brand" :to="url()"><Icon name="branch"/>Shared CAD</RouterLink>
        <a :href="'https://github.com/Arrow-air/project-'+project" target="_blank" rel="noopener">Arrow-air/project-{{ project }} ↗</a>
      </div>
      <div class="row" v-if="auth">
        <span v-if="auth.login">@{{ auth.login }}</span>
        <!-- With a draft open, Propose this change offers Connect GitHub as a step of its GitHub path. -->
        <button v-if="auth.configured && !draftOnly && (auth.login || !(auth.dual && draft))" :disabled="busy" @click="connect">{{ auth.login?'Disconnect':'Connect GitHub' }}</button>
        <span class="state" v-if="draftOnly">Drafts only · GitHub read only</span>
        <button :disabled="busy" @click="load">Refresh</button>
      </div>
    </header>
    <p v-if="auth?.pilot" class="banner">Publishing pilot · Anyone can edit and save a draft. Invited contributors can check geometry and propose changes.</p>
    <p v-if="auth?.reviewer" class="banner">Team preview · Drafts are private to you. Download a copy to share it.</p>
    <p class="banner" v-if="auth?.personalFork">Private CAD preview · Practice is local. Public PRs and comments go to real GitHub repositories.</p>
    <p v-if="index?.staleAt && !route.query.pr" class="banner" role="status">GitHub is unavailable. Showing the last verified snapshot from {{ new Date(index.staleAt).toLocaleString() }}. Refresh before sharing.</p>
    <p class="error" role="alert" v-if="error">{{ error }}</p>
    <p v-if="candidate" class="banner"><a href="https://github.com/Arrow-air/project-caribou/pull/76" target="_blank" rel="noopener">Baseline under review ↗</a> · Explore and draft now. This preview does not create branches or publish changes.</p>
    <p v-if="busy && !transfer" role="status">Contacting GitHub…</p>
    <AssemblyView v-if="index && publishedSections.length && !route.query.pr && !draft && !exercise && !published" class="overview"
        :key="index.base_sha+':'+publishedSections.join(',')" :names="publishedSections" :sha="index.base_sha"
        :candidate="candidate" :origin="editorOrigin" :read="readSection" :disabled="busy||!restoredDraftChecked"
        @open="openAssembly" @edit="edit($event,false)" @download="download"/>
    <CadGuide v-if="!exercise && !published" :key="route.query.pr?'review':draft?'draft':'start'"
      :mode="route.query.pr?'review':draft?'draft':'start'" :draft-only="draftOnly" :can-practice="!route.query.pr && !draft"
      :ready="restoredDraftChecked && !busy" @practice="practice"/>
    <DraftList v-if="restoredDraftChecked && !exercise && !published && !route.query.pr" :compact="!!draft" :drafts="book.state.listed"
      :open="draft && drafts.open ? {key:drafts.open.key,where:drafts.open.where,name:draft.name,title:draft.title,saved_at:savedAt} : null"
      :labels="sections" :signed-in="!!book.state.user" :can-sign-in="remote && !book.state.user" :account-error="book.state.accountError"
      :browser-error="book.state.browserError" :clashes="book.state.clashes" :moved="book.state.moved" :busy="busy"
      @open="openListed" @discard="discardListed" @move="moveDrafts" @keep="keepClash" @retry="retryAccount" @sign-in="requireSignIn"/>
    <div v-if="exercise" class="stack">
      <article class="box">
        <span class="state">Practice · 2 of 2</span><h2>Compare the two plates</h2>
        <p>Toggle Before and After, then use Overlay to see what moved. {{ draftOnly ? 'For a real edit, save a local draft and download it to share.' : 'For a real edit, describe the change and request a review.' }}</p>
        <div class="row actions">
          <button class="primary" @click="finishPractice">Finish practice</button>
          <button @click="frame={practice:true,name:'Practice plate',text:exercise.after,mode:'create'}">Try another width</button>
          <small>Practice only · closing this page clears the sample. No fork or PR.</small>
        </div>
      </article>
      <DesignCompare :key="exerciseVersion" :before="exercise.before" :after="exercise.after"/>
      <GitChangeSummary :before="exercise.before" :after="exercise.after"/>
    </div>
    <article v-else-if="published" class="box">
      <h2>Pull request opened</h2>
      <p>#{{ published.number }} · {{ published.title }}. Checks, reviews and discussion are on its review page.</p>
      <p v-if="published.first_pr">{{ published.mode==='managed' ? 'A maintainer starts the checks on this PR.' : 'A maintainer starts the checks on your first PR.' }}</p>
      <div class="row actions">
        <RouterLink :to="url(published.number)">Review #{{ published.number }} in 3D</RouterLink>
        <a :href="published.url" target="_blank" rel="noopener">Open on GitHub ↗</a>
      </div>
    </article>
    <template v-else-if="route.query.pr">
      <p v-if="draft" class="banner">Your draft <strong>{{ draft.name }}</strong> is {{ saved!=='saved'?'open in this tab':where==='account'?'saved to your account':'saved in this browser' }}.
        <RouterLink :to="url()">Resume draft →</RouterLink></p>
      <div v-if="review && review.number===Number(route.query.pr)" class="stack">
        <article class="box">
          <a :href="review.url" target="_blank" rel="noopener">GitHub #{{ review.number }} ↗</a>
          <h2>{{ review.title }}</h2>
          <code>{{ review.path || path(review.name) }} · {{ short(review.base_sha) }} → {{ short(review.head_sha) }}</code>
          <div class="row actions">
            <button class="primary" @click="preview(review)">{{ review.before?'Compare in 3D':'View new design' }}</button>
            <a :href="review.url" target="_blank" rel="noopener">Discuss and merge on GitHub ↗</a>
          </div>
          <p>Showing the revisions fetched from GitHub at head {{ short(review.head_sha) }}. Refresh to check for later commits.</p>
          <p v-if="caribou && review.before && !compare">Large comparisons may pause this tab on first load. You can read the summary without loading 3D.</p>
        </article>
        <DesignCompare v-if="compare && review.before" :key="review.head_sha" :before="review.before" :after="review.after" @inspected="inspected=review.head_sha"/>
        <GitChangeSummary :before="review.before"  :after="review.after"/>
        <GitPullStatus :key="review.head_sha+':'+review.number" :project="project" :number="review.number" :head="review.head_sha" :login="auth?.pilot?null:auth?.login??null"
          :configured="!!auth?.configured && !auth.pilot" :inspected="inspected===review.head_sha" @connect="connect" @reload="load"/>
      </div>
    </template>
    <div v-else-if="draft" class="stack">
      <article class="box">
        <div class="row"><span class="state">{{ where==='account'?'Private draft':'Local draft' }} · not published</span>
          <small v-if="saved==='saved'">{{ restored?'Restored · ':'' }}{{ where==='account'?'Saved to your account':'Saved in this browser' }}{{ savedAt?' '+new Date(savedAt).toLocaleTimeString():'' }}</small>
          <small v-else-if="!saved">Saving…</small>
          <small v-else-if="conflict" class="warn" role="alert">Another tab {{ where==='account'?'or device ':'' }}changed or removed the saved draft. This copy is not saved. Download it before reopening. <button type="button" @click="reopenSaved">Reopen saved draft</button></small>
          <small v-else-if="saved==='memory'" class="warn">{{ storeNote || 'Not saved: this browser blocks local storage. Download a copy.' }}</small>
          <small v-if="saved==='saved' && storeNote" class="warn" role="status">{{ storeNote }}</small></div>
        <h2 ref="draftStatus" tabindex="-1">{{ sections[draft.name] || draft.name }}</h2>
        <p v-if="transfer || desktopHint" role="status">{{ transfer || desktopHint }}</p>
        <p v-if="desktopError" class="error" role="alert">{{ desktopError }}</p>
        <code>{{ draft.repo }} · {{ candidate ? 'review' : 'main' }} @ {{ short(draft.base_sha) }} · {{ path(draft.name) }}</code>
        <p v-if="base?.state==='movable'" class="warning">Main moved to {{ short(base.main) }}; this design is unchanged there.
          <button type="button" :disabled="busy" @click="rebase">Move draft to {{ short(base.main) }}</button></p>
        <p v-else-if="base" class="warning" role="alert">Main moved to {{ short(base.main) }}. {{ base.reason }}
          Download your draft, open the latest version and reapply your change.</p>
        <form class="compose" @submit.prevent="publish">
          <label>{{ draftOnly ? 'Draft title' : 'PR title' }}<input :disabled="busy" v-model.trim="draft.title" required maxlength="160"></label>
          <label>Description<textarea :disabled="busy" :value="draft.body" @input="draft.body=($event.target as HTMLTextAreaElement).value" rows="3" maxlength="20000" placeholder="Why this change? How did you check it?"></textarea></label>
          <label class="check"><input type="checkbox" :disabled="busy" v-model="draft.summary"> Add the engineering change summary to the description</label>
          <details v-if="draft.summary && notice"><summary>Preview the generated summary</summary><pre>{{ notice }}</pre></details>
          <p v-if="description.length>20000" class="warn">The description is over 20,000 characters. Shorten it or leave out the summary.</p>
          <p v-if="draftOnly">{{ where==='account' ? 'Saved drafts stay private on your Arrow account. Download a copy to share.' :
            'Saved drafts stay in this browser. Download a copy to share or move to another computer.' }} Publishing is off; no branch or PR has been created.</p>
          <p v-else-if="!auth?.login && !auth?.dual">Publishing needs a connected GitHub account. Your draft stays {{ where==='account'?'on your Arrow account':'in this browser' }} while you sign in.</p>
          <p v-else-if="!auth?.personalFork && !auth?.dual">This will create a public branch on your fork and propose the change to Arrow. It won’t merge anything.
            <a :href="'https://github.com/'+draft.repo+'/fork'" target="_blank" rel="noopener">Set up your fork on GitHub ↗</a>
          </p>
          <div class="row">
            <button type="button" :disabled="busy || conflict" @click="frame={mode:'create',text:draft.document,name:draft.name,base:draft.base_sha}">Keep editing</button>
            <button v-if="caribou" type="button" :disabled="busy" @click="download(draft.name)">Download draft .sc</button>
            <button type="button" @click="downloadJson(draft.document,draft.name)">Download JSON</button>
            <button v-if="!draftOnly && auth?.login && !auth.personalFork && !auth.dual" class="primary" :disabled="busy || !publishable">Open public PR</button>
            <button v-else-if="!draftOnly && auth?.configured && !auth.login && !auth.dual" type="button" class="primary" :disabled="busy" @click="connect">Connect GitHub to publish</button>
            <button type="button" :disabled="busy" @click="closeDraft">Close draft</button>
            <button type="button" :disabled="busy || conflict" @click="discard">Discard</button>
          </div>
        </form>
      </article>
      <DesignCompare defer v-if="draft.before" :key="draftVersion" :before="draft.before" :after="draft.document"/>
      <GitChangeSummary :before="draft.before" :after="draft.document"/>
      <PublishChoice v-if="auth?.dual && !draftOnly" :project="project" :login="auth.login" :name="draft.name" :file="path(draft.name)" :document="draft.document"
        :existing="draft.before!==null" :base="draft.base_sha" :title="draft.title" :description="description"
        :busy="busy" :allowed="publishable" @connect="connect" @working="working=$event" @published="publishedDraft"/>
      <article v-else-if="!caribou && auth?.personalFork && auth.login" class="box">
        <ForkSteps :project="project" :login="auth.login" :name="draft.name" :document="draft.document"
          :existing="draft.before!==null" :base="draft.base_sha" :title="draft.title" :description="description"
          :busy="busy" :allowed="publishable" @working="working=$event" @published="publishedDraft"/>
      </article>
    </div>
    <div v-else-if="index" class="layout">
      <div class="content">
        <article class="box">
          <template v-if="!caribou">
            <code>main / {{ short(index.base_sha) }}</code>
            <h2>SolidCraft designs</h2>
            <p v-if="!index.designs.length">No designs under <code>{{ cadFolder(project) }}</code> yet. Existing build123d sources stay in place.</p>
            <div class="row design" v-for="d of index.designs" :key="d.name">
              <strong class="grow">{{d.name}}</strong>
              <div class="row section-actions">
                <button :disabled="busy || !restoredDraftChecked" @click="edit(d.name,true)">View 3D</button>
                <button :disabled="busy || !restoredDraftChecked" @click="edit(d.name,false)">Edit a copy</button>
              </div>
            </div>
          </template>
          <p v-else-if="!publishedSections.length">No public Caribou sections are available yet.</p>
          <template v-else>
            <h3>Working on Caribou PT1.5</h3>
            <p class="intro">Choose <b>Open in SolidCraft</b> for the whole airframe. Download your edits to keep them. For a draft or pull request, select a section here, choose <b>Edit a copy</b>, then <b>Review draft</b>.</p>
            <p>Only published sections are shown. No Fusion history. Materials are unverified. Not a manufacturing release.</p>
          </template>
          <div v-if="caribou" class="desktop">
            <div><strong>Working in SolidCraft desktop?</strong>
              <p>Open the downloaded .sc file, add a feature and save. Bring it back here to compare in 3D. No Git setup or automatic sync.</p></div>
            <input hidden ref="desktopInput" type="file" accept=".sc" @change="bringBack"/>
            <button type="button" :disabled="busy || !restoredDraftChecked" @click="desktopInput?.click()">Import desktop changes</button>
            <p v-if="transfer || desktopHint" class="feedback" role="status">{{ transfer || desktopHint }}</p>
            <p v-if="desktopError" class="feedback error" role="alert">{{ desktopError }}</p>
          </div>
        </article>
        <article v-if="!caribou" class="box">
          <h3>New design</h3>
          <label>File name<input v-model.trim="name" maxlength="80" placeholder="sample-plate"></label>
          <p v-if="name && !validName">Choose an unused name with lowercase letters, numbers and single hyphens.</p>
          <p v-else>{{ cadFile(project, name || '…') }} · local until you publish</p>
          <div class="row actions">
            <button class="primary" :disabled="!validName || busy" @click="create(true)">Try sample plate</button>
            <button :disabled="!validName || busy" @click="create(false)">Blank design</button>
            <label class="upload" v-if="validName">Import JSON<input type="file" accept=".json" @change="upload"></label>
          </div>
        </article>
      </div>
      <aside>
        <h3>CAD pull requests</h3>
        <RouterLink v-for="p of index.pulls" :key="p.number" :to="url(p.number)">#{{ p.number }} · {{ p.title }}</RouterLink>
        <p v-if="!index.pulls.length">No open CAD branches found.</p>
        <label>Review by PR number<input v-model="pr" type="number" min="1" placeholder="123"></label>
        <RouterLink v-if="Number(pr)>0" :to="url(Number(pr))">Open #{{ pr }} →</RouterLink>
      </aside>
    </div>
    <Editor v-if="editor" :key="frame?.solo?'solo':'standard'" v-bind="editor" :assembly="context"
      @solo="frame && (frame.solo=true)" stage-only :desktop-base="caribou ? frame?.base || review?.head_sha : undefined" :can-copy="canCopy" @copy="keepPreview" :save="stage" @baseline="sampleBase=$event" @inspected="review && (inspected=review.head_sha)" @close="frame=undefined"/>
  </section>
</template>
<style scoped src="./cad.css"></style>
<style scoped>
.overview {margin-bottom:16px}
.intro,.desktop p {color:var(--fg-2);line-height:1.55}
.desktop {display:flex;align-items:center;flex-wrap:wrap;gap:12px;padding:16px 0 0;border-top:1px solid var(--border)}
.desktop div {flex:1 1 235px}
.desktop .feedback {flex-basis:100%;margin:0}
.desktop .error {color:var(--red-11,#c43c3c)}
.design .grow {flex-basis:115px}
.section-actions {gap:7px}
@media(max-width:620px){.section-actions{width:100%}.section-actions button{padding:9px 8px}.desktop button{min-height:40px}}
.stack { display:grid; gap:16px; grid-template-columns:minmax(0,1fr) }
.banner,.warning { padding:10px 14px; border-radius:10px; background:var(--surface-hover); margin:0 0 12px }
.warning { margin:10px 0 0 }
.warn { color:var(--amber-11,#c69026) }
.check { display:flex; align-items:center; gap:8px }
.check input { width:auto; margin:0 }
pre { white-space:pre-wrap; overflow-wrap:anywhere; font:12px var(--font-mono); background:var(--surface-hover); padding:10px; border-radius:8px; max-height:40vh; overflow:auto }
details summary { cursor:pointer; font-size:12px }
</style>
