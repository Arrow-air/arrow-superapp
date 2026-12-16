// Exercise the same import checks, text encoder and transforms as the browser.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {webcrypto} from 'node:crypto';
import {pin} from '../solidcraft.mjs';

const bridge=readFileSync(new URL('../../../cad-editor/bridge.html',import.meta.url),'utf8');
const extract=(a,b)=>bridge.slice(bridge.indexOf(a),bridge.indexOf(b,bridge.indexOf(a)));
const source=extract('const objects =','let port;')+extract('const column=','async function read(name)');
const {placements,times,sectionText,hydrate,verify}=runInNewContext(
  source+';({placements,times,sectionText,hydrate,verify})',{crypto:webcrypto,TextEncoder,TextDecoder});
const matrix=x=>[[1,0,0,0],[0,1,0,0],[0,0,1,0],[x,0,0,1]];

test('instance paths share a mesh, not a placement; apply the local STEP correction first',()=>{
  const tree={components:[{id:0,children:[{component:1,name:'base:1',transform:matrix(10)}]},
    {id:1,parent:0,children:[1,2].map(n=>({component:2,name:'clip:'+n,transform:matrix(n*100)}))},
    {id:2,parent:1}]};
  const name='part',other='part (base:1/clip:2)';
  const world=placements(tree,[{name},{name:other}]);
  assert.equal(times(world(name,2),matrix(-100).flat())[12],10);
  assert.equal(times(world(other,2),matrix(-100).flat())[12],110);
  assert.equal(placements(tree,[{name}])(name,2),null);
});
test('no-op preserves decimal spelling, a parameter changes only its own block',()=>{
  const original='{\n  "body_offsets": {"a":[1.0,0.0]},\n  "params": []\n}\n';
  const doc=JSON.parse(original);
  assert.equal(sectionText(original,doc),original);
  doc.params.push({name:'width',expr:'1 mm'});
  assert.equal(sectionText(original,doc),original.replace('[]','[\n    {"expr":"1 mm","name":"width"}\n  ]'));
});
test('refuse arbitrary references before fetching, reject damaged public objects',async()=>{
  const feature={type:'import',step:'',step_blob:'blobs/'+'1'.repeat(64)+'.step'};
  await assert.rejects(hydrate(JSON.stringify({features:[feature]})),/baseline/);
  const hash='4210048d5d627e3bb41d364104cca5e2dc3ee51c03c923b5c5055fdf1bfe8106';
  await assert.rejects(verify(new Uint8Array(20),hash),/size/);
  await assert.rejects(verify(new Uint8Array(2883878),hash),/checksum/);
});

const active=()=>{
  const code=extract('const objects =','let port;');
  return runInNewContext(code+ `;({
    sections,validateSource,position,assertTarget,resumeSection,viewAssembly,
    setContext(c){context=c;}
  })`,{crypto:webcrypto,TextEncoder,TextDecoder,Blob});
};
test('native assembly rejects swapped sources, extra imports and links before opening a file',()=>{
  const {validateSource,sections}=active();
  const feature={type:'import',step_blob:'blobs/'+sections.frame.hash+'.step'};
  const doc={format:'solidcraft/92',features:[feature]};
  const check=(d,section=sections.frame)=>validateSource(JSON.stringify(d),section);
  check(doc);
  assert.throws(()=>check(doc,sections['mounts-and-guides']),/single published import/);
  assert.throws(()=>check({...doc,features:[feature,feature]}),/single published import/);
  assert.throws(()=>check({...doc,links:{1:{file:'different.sc'}}}),/single published import/);
});
test('the editor opens published sources in the pinned format or older and explains newer ones',()=>{
  const {validateSource,sections}=active();
  const doc=format=>JSON.stringify({format,features:[{type:'import',step_blob:'blobs/'+sections.frame.hash+'.step'}]});
  validateSource(doc('solidcraft/1'),sections.frame);
  validateSource(doc('solidcraft/'+pin.format),sections.frame);
  const newer=pin.format+1;
  assert.throws(()=>validateSource(doc('solidcraft/'+newer),sections.frame),{message:
    `Frame was saved by a newer SolidCraft (format ${newer}). This editor runs SolidCraft ${pin.version} (format ${pin.format}) `+
    'and updates daily. Try again after the next update.'});
  for(const format of ['solidcraft/092','freecad/1',undefined])
    assert.throws(()=>validateSource(doc(format),sections.frame),/single published import for Frame/);
});
test('assembly viewer validates all source identities before loading and never acts as a section',async()=>{
  const {sections,viewAssembly,position,assertTarget,setContext,resumeSection}=active();
  const item=key=>({key,text:JSON.stringify({format:'solidcraft/92',features:[
    {type:'import',step_blob:'blobs/'+sections[key].hash+'.step'}]})});
  const frame=item('frame');
  for(const items of [[],[frame,frame],[{...frame,key:'other'}]])
    await assert.rejects(viewAssembly({},items),/published sections|Invalid section/);
  await assert.rejects(viewAssembly({},[frame,{...frame,key:'mounts-and-guides'}]),/single published import/);
  setContext({viewer:true,root:'root'});
  const app={request:async()=>({document_id:'root'})};
  assert.equal((await position(app)).location,'assembly');
  assert.throws(()=>assertTarget({document_id:'root'}),/not a section draft/);
  await assert.rejects(resumeSection(app),/No editable section/);
});
test('native assembly never exports the parent or another document after Finish Edit',async()=>{
  const {position,assertTarget,setContext,resumeSection}=active();
  const ctx={child:'edit',root:'root',label:'Frame',path:'Frame-test.sc',component:2,occurrence:4};
  setContext(ctx);
  let document_id='edit';
  const app={request:async()=>({document_id}),execute:async c=>{
    if(c==='component.edit_in_place'){document_id='wrong';return {};}
    return {active_document_id:document_id,documents:[{active:true,document_id,path:'another.sc'}]};
  }};
  assert.equal((await position(app)).location,'section');
  assertTarget(await position(app));
  document_id='root';
  assert.equal((await position(app)).location,'assembly');
  assert.throws(()=>assertTarget({document_id}),/Return to Frame/);
  await assert.rejects(resumeSection(app),/original link/);
  assert.equal((await position(app)).location,'other');
  assert.throws(()=>assertTarget({document_id}),/Return to Frame/);
  assert.equal(ctx.child,'edit');
});
