// The engineering change summary the browser shows and adds to PR descriptions (GitSummary.ts).
import test from 'node:test';
import assert from 'node:assert/strict';
import {headline, markdown, summarize} from '../../../src/modules/cad/GitSummary.ts';

const doc=(params,features,extra={})=>JSON.stringify({format:'solidcraft/92',name:'plate',units:'mm',...extra,params,features});
const box={id:1,name:'Base',type:'extrude',depth:'thickness'};
const hole={id:2,name:'Hole',type:'hole',d:'5 mm'};
const before=doc([{name:'width',expr:'80 mm'},{name:'thickness',expr:'4 mm'}],[box,hole]);

test('parameters, added/removed/modified features, order and settings are all reported',()=>{
  const after=doc([{name:'width',expr:'96 mm'},{name:'slot',expr:'3 mm'}],
    [{...hole,name:'Bolt hole',d:'6 mm'},{...box},{id:3,name:'Fillet',type:'fillet',r:'1 mm'}],{units:'in'});
  const s=summarize(before,after);
  assert.equal(s.kind,'modified');
  assert.deepEqual(s.params,[{name:'width',before:'80 mm',after:'96 mm'},{name:'thickness',before:'4 mm',after:null},{name:'slot',before:null,after:'3 mm'}]);
  assert.deepEqual(s.added.map(f=>f.id),['3']);assert.deepEqual(s.removed,[]);
  assert.deepEqual(s.modified,[{id:'2',name:'Bolt hole',type:'hole',fields:['name','d'],renamed:'Hole'}]);
  assert.equal(s.reordered,true);
  assert.deepEqual(s.meta,[{label:'units',before:'mm',after:'in'}]);
  assert.equal(headline(s),'3 parameters · 1 added · 1 modified · timeline reordered · 1 setting');
});

test('new, unchanged and formatting-only documents',()=>{
  assert.equal(headline(summarize(null,before)),'New design · 2 features · 2 parameters');
  assert.equal(summarize(before,before).kind,'unchanged');
  const pretty=JSON.stringify(JSON.parse(before),null,2);
  assert.equal(headline(summarize(before,pretty)),'Formatting only');
  assert.throws(()=>summarize(null,'{"format":1}'),/SolidCraft/);
});

test('Markdown keeps values in code spans and cannot inject tables, HTML or links',()=>{
  const after=doc([{name:'width|<img src=x>',expr:'9`6 | mm\n'},{name:'thickness',expr:'4 mm'}],[box,hole]);
  const text=markdown(summarize(before,after),{path:'cad/solidcraft/plate.json',base:'a'.repeat(40)});
  assert.match(text,/^### Engineering change summary/);
  assert.match(text,/base `aaaaaaaaaaaa`/);
  assert(!text.includes('<img'));
  assert(text.includes('| width | `80 mm` | — |'));
  const row=text.split('\n').find(l=>l.startsWith('| width  img'));
  assert.equal(row,'| width  img src=x  | — | `9ʼ6 \\| mm ` |');
  assert.match(text,/does not check geometry/);
  const many=doc(Array.from({length:60},(_,i)=>({name:'p'+i,expr:i+' mm'})),[]);
  assert.match(markdown(summarize(doc([],[]),many),{path:'x',base:'b'.repeat(40)}),/…and 20 more parameters/);
});
