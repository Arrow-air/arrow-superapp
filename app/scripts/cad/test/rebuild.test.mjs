import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {rebuildGate} from '../rebuild.mjs';
import {configuredPublisher} from '../publishing.mjs';
import {pin} from '../solidcraft.mjs';
const sha='a'.repeat(40);
const f={type:'import',id:2,file:'Frame.step',step:'',step_blob:'blobs/'+'b'.repeat(64)+'.step'};
const d={format:'solidcraft/92',features:[f],params:[]};
const str=JSON.stringify;
const args={project:'caribou',name:'frame',base_sha:sha,document:str({...d,params:[{name:'x',expr:'2 mm'}]})};
function fixture(){
  const t={time:1000,count:0,extra:{},base:sha};
  const gate=rebuildGate({token:'test',now:()=>t.time,
    read:async method=>method==='list'?{base_sha:t.base,staleAt:t.staleAt}:{sha,document:str(d)},
    fetchImpl:async (url,opt)=>{
      t.count++;assert.equal(url,'https://cad-check.arrowair.com/rebuild/frame');
      assert.equal(opt.headers.Authorization,'Bearer test');assert.equal(opt.redirect,'error');
      assert.equal(opt.body,args.document);
      if(t.fail)return Response.json({error:'Feature 2 failed to rebuild. Check its references in SolidCraft.'},{status:422});
      return Response.json({version:pin.version,section:'frame',bodies:63,features:1,warnings:1,volume_mm3:42,
        sha256:createHash('sha256').update(opt.body).digest('hex'),...t.extra});
    }});
  return {t,gate};
}
test('receipt binds actor, section, bytes and base for 15 minutes, ignores client verdicts',async()=>{
  const {t,gate}=fixture();
  assert.throws(()=>gate.receipt('a',{...args,passed:true}));
  const r=await gate.check('a',{...args,title:'private notes',token:'never forwarded'});
  assert.equal(gate.receipt('a',args).sha256,r.sha256);
  assert.throws(()=>gate.receipt('b',args));
  for(const change of [{name:'mounts-and-guides'},{base_sha:'b'.repeat(40)},{document:args.document+' '}])
    assert.throws(()=>gate.receipt('a',{...args,...change}));
  t.time+=900000;assert.throws(()=>gate.receipt('a',args));
});
test('missing checker, stale base, modified imports and moved assemblies fail closed',async()=>{
  const {t,gate}=fixture();
  assert.equal(configuredPublisher({CAD_PUBLISHING:'pilot'}),undefined);
  assert.equal(configuredPublisher({CAD_PUBLISHING:'dual'}),undefined);
  for(const change of [{project:'quiver'},{name:'other'},{document:str(d)},{document:str({...d,occurrences:[]})},
    {document:str({...d,features:[{...f,step:'private'}]})}])
    await assert.rejects(gate.check('a',{...args,...change}));
  // Section 10, Longshot, went with the 17 Dec release (18 Dec, Caribou #88): no Caribou section to check.
  await assert.rejects(gate.check('a',{...args,name:'longshot'}),/Choose an existing Caribou section/);
  t.staleAt=42;await assert.rejects(gate.check('a',args));t.staleAt=0;
  t.base='b'.repeat(40);await assert.rejects(gate.check('a',args));assert.equal(t.count,0);
});
test('rebuild failure or inconsistent report never gives approval',async()=>{
  const {t,gate}=fixture();
  t.fail=true;await assert.rejects(gate.check('a',args),/Feature 2/);t.fail=false;
  const [major,minor]=pin.version.split('.').map(Number);
  // The checker may already run the next release during a daily upgrade, never an older one.
  t.extra={version:`${major}.${minor+1}.0`};assert.equal((await gate.check('upgrading',args)).version,`${major}.${minor+1}.0`);
  // A record section's draft that only moves parts: nothing of its own to measure.
  t.extra={volume_mm3:0};assert.equal((await gate.check('moved only',args)).volume_mm3,0);
  for(const x of [{version:'latest'},{version:'0.0.0'},{version:undefined},{sha256:'bad'},{bodies:0},{bodies:-1},{features:3},{volume_mm3:null},{volume_mm3:-1},{section:'other'}]){
    t.extra=x;await assert.rejects(gate.check('a',args));assert.throws(()=>gate.receipt('a',args));
  }
});

test('landing gear: checked like frame and mounts once it is on main; refused while it is not', async () => {
  const gear = { ...f, file: 'Landing gear.step', step_blob: 'blobs/' + 'e'.repeat(64) + '.step' };
  const before = { ...d, features: [gear] };
  const args = { project: 'caribou', name: 'landing-gear', base_sha: sha, document: str({ ...before, params: [{ name: 'x', expr: '2 mm' }] }) };
  const checked = [];
  const gate = (onMain) => rebuildGate({
    token: 'test',
    read: async (method) => {
      if (method === 'list') return { base_sha: sha };
      if (!onMain) throw Object.assign(Error('Cannot open this revision. Refresh or review it on GitHub.'), { status: 400 });
      return { sha, document: str(before) };
    },
    fetchImpl: async (url, options) => {
      checked.push(url);
      return Response.json({ version: pin.version, section: 'landing-gear', bodies: 90, features: 1, warnings: 0, volume_mm3: 7,
        sha256: createHash('sha256').update(options.body).digest('hex') });
    },
  });
  await assert.rejects(gate(false).check('a', args), /Cannot open this revision/);
  assert.equal(checked.length, 0);
  const ready = gate(true);
  assert.equal((await ready.check('a', args)).bodies, 90);
  assert.deepEqual(checked, ['https://cad-check.arrowair.com/rebuild/landing-gear']);
  assert.equal(ready.receipt('a', args).bodies, 90);
  await assert.rejects(ready.check('a', { ...args, name: 'wing' }), /existing Caribou section/);
});
