// npm run build && npm run test:cad:browser. Offline: no accounts, upstream calls, editors or model downloads.
// Caribou PT1.5 on the 18 Dec release (nine sections; section 10, Longshot, taken out, decision d-2f6ca):
// the overview lists its sections and offers its complete download, and "About this model" describes
// it. A revision that still has Longshot (the 17 Dec release, dropped on 18 Dec after Caribou #88)
// shows the same nine: Longshot is never listed or read, and its 22,678-body download is not offered.
const {chromium}=require('playwright-core');
const {createServer}=require('node:http');
const assert=require('node:assert/strict');

const repo='Arrow-air/project-caribou',base_sha='a'.repeat(40);
const step={frame:'0f66c4162ffb75825a98ced725011976f0fee678287e9e15fbf3417a78bedb00',
  'mounts-and-guides':'d5417e9ae958ee76a9bd387714f9011a82ac7bf2187b4d8424e0228a4099e7b1',
  'landing-gear':'71e0ce469625b860b422f488417d26b9875fea5c656154a890229025a3c54575'};
const records={propulsion:'502185dc449322b73944ef4c9524c5d4c19bd09ff607f33320ab4e85e83e0906',
  power:'d54061a6d3bd28093f6263c71566ea72e40e5f7e01c3a8c2c463b95088647744',
  avionics:'facb04c3069a55eccbf6968c662e3b11ad17a377e8bad3c83af81495c2673d1c',
  sensors:'fd1f5f5075a3907c20873aba288f022b824ce56a77716472436d334cf885bbdf',
  harness:'68602eb1b75449730fa102aaf5fa1e0b93bc9983982b0294b66a57531d05dc7a',
  fasteners:'c1380d34578b2648d44022ca9a7098c1898b46fa5b8716f196be0b2013088101'};
const empty='blobs/e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855.step';
// Each section's import as published; the rest of the document is a stand-in (no preview matches it).
const documentFor=name=>JSON.stringify({format:'solidcraft/92',name,params:[],features:[step[name]
  ?{id:1,type:'import',step:'',step_blob:'blobs/'+step[name]+'.step'}
  :{id:1,type:'import',step:'',step_blob:empty,records:null,records_blob:'blobs/'+records[name]+'.records',link_faces:[]}]});
const nine=[...Object.keys(step),...Object.keys(records)];
const release={hash:'59a6169727c10d079522c4421594e391924417a31eb39ac24a03e47ac6deaffa',mb:83,bodies:'21,822',
  repairs:'propulsion, power, avionics, sensors and fasteners'};
// What the gateway lists: Caribou main, and a revision from before Caribou #88 with Longshot.
const cases=[{label:'main',listed:nine},{label:'with Longshot',listed:[...nine,'longshot']}];
async function run(){
  const {production}=await import('../scripts/cad/production.mjs');
  const browser=await chromium.launch({channel:'chrome',args:['--enable-unsafe-swiftshader']});
  const server=createServer(production({})).listen(0,'127.0.0.1');
  await new Promise(resolve=>server.once('listening',resolve));
  const site='http://127.0.0.1:'+server.address().port;
  const issues=[];
  try{
    for(const c of cases){
      const ctx=await browser.newContext({viewport:{width:1340,height:860}});
      ctx.setDefaultTimeout(11000);
      await ctx.route('**/*',async r=>{
        const q=r.request(),u=new URL(q.url());
        if(u.origin!==site)return r.abort();
        if(!u.pathname.startsWith('/api/cad/github/'))return r.continue();
        const body=q.postDataJSON();
        switch(u.pathname.split('/').pop()){
          case 'session':return r.fulfill({json:{configured:false,login:null}});
          case 'list':return r.fulfill({json:{repo,base_sha,pulls:[],
            designs:c.listed.map(name=>({name,path:'pt1.5/cad/solidcraft/'+name+'.json'}))}});
          case 'read':
            // Only the nine sections are ever read: Longshot is no section, even where listed.
            if(!nine.includes(body.name))issues.push(c.label+': read '+body.name);
            return r.fulfill({json:{sha:base_sha,document:documentFor(body.name)}});
          case 'status':return r.fulfill({status:503,json:{error:'No check status'}});
          default:issues.push(u.pathname);return r.abort();
        }
      });
      const p=await ctx.newPage();
      p.on('pageerror',e=>issues.push(e.message));
      await p.goto(site+'/#/caribou/overview/cad',{waitUntil:'domcontentloaded'});
      const card=p.getByLabel('Caribou assembly',{exact:true});
      await card.waitFor();
      // The release's nine sections; no Longshot layer.
      await card.locator('.layer').nth(nine.length-1).waitFor();
      assert.equal(await card.locator('.layer').count(),nine.length);
      assert.equal(await card.locator('.layer .select').filter({hasText:/^Longshot/}).count(),0);
      // The complete release with exactly these sections: its download and size.
      const download=card.locator('.release a');
      await download.waitFor();
      assert.equal(await download.getAttribute('href'),'https://supabase.arrowair.com/storage/v1/object/public/'+
        'sa-cad-pt15-assemblies-v1/sha256/'+release.hash+'?download=Caribou-PT15-Full.sc');
      assert.match(await download.textContent(),new RegExp(' · '+release.mb+' MB \\.sc$'));
      assert.match(await card.locator('.release span').textContent(),new RegExp('Opening all '+nine.length+' in SolidCraft'));
      assert.equal(await card.locator('.launch').getAttribute('title'),'Open all '+nine.length+' sections in SolidCraft');
      // About this model: the release's body count, how close the preview is, and import notes.
      const about=p.locator('details.about');
      await about.locator('summary').click();
      const text=(await about.textContent()).replace(/\s+/g,' ');
      assert.ok(text.includes('original '+release.bodies+'-body aircraft'),text);
      assert.ok(text.includes('every part within about 1 mm of the model'),text);
      assert.ok(text.includes('Some imported parts in '+release.repairs+' need repair'),text);
      assert.ok(!/Longshot|22,678/.test(text),text);
      console.log('PASS '+c.label+' ('+c.listed.length+' listed): nine sections, the '+release.hash.slice(0,8)+
        ' download ('+release.mb+' MB), '+release.bodies+' bodies, Longshot not listed or read');
      await ctx.close();
    }
    assert.deepEqual(issues,[]);
  }finally{await browser.close();server.closeAllConnections();server.close();}
}
run().catch(e=>{console.error(e);process.exitCode=1;});
