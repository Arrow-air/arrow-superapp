// Exercise the same import checks, text encoder and transforms as the browser.
import assert from 'node:assert/strict';
import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {webcrypto} from 'node:crypto';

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
