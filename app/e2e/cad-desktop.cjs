// Import desktop changes takes a .sc whatever it is called, zipped or unzipped (decision d-63e0e).
// Offline, fresh profile, the built app (npm run build first) with the CAD API stubbed. The picker
// has no file-type filter, so a renamed file can be chosen; the worker judges the content. The test
// geometry is the right size but not Caribou's, so a file it accepts goes through every check and
// stops at the last one, the original geometry's hash: proof that the design itself was found and
// read. (The real round trip is the arrow-cad real-editor smoke.) Dropping a file, or the folder an
// unzipped .sc became, on the card does the same.
const {chromium}=require('playwright-core');
const {createServer}=require('node:http');
const {mkdtempSync,mkdirSync,writeFileSync,rmSync}=require('node:fs');
const {tmpdir}=require('node:os');
const path=require('node:path');
const assert=require('node:assert/strict');

const hashes={
  frame:'0f66c4162ffb75825a98ced725011976f0fee678287e9e15fbf3417a78bedb00',
  'mounts-and-guides':'d5417e9ae958ee76a9bd387714f9011a82ac7bf2187b4d8424e0228a4099e7b1'
};
const names=Object.keys(hashes), base='a'.repeat(40);
const step='blobs/'+hashes['mounts-and-guides']+'.step';
const documentFor=(name,extra=[])=>JSON.stringify({format:'solidcraft/93',name,params:[],occurrences:[],features:[
  {id:1,type:'import',step:'',step_blob:'blobs/'+hashes[name]+'.step'},...extra]});

const button=(scope,name)=>scope.getByRole('button',{name,exact:true});

async function run(){
  const {zipSync,strToU8}=await import('fflate');
  const {production}=await import('../scripts/cad/production.mjs');
  // A Mounts and guides .sc with one added feature, and its geometry the right size but all zeros.
  const files=(prefix='')=>({[prefix+'container.json']:strToU8('{"format":"solidcraft-container/1"}'),
    [prefix+'document.json']:strToU8(documentFor('mounts-and-guides',[{id:2,type:'scale',factor:1.01}])),
    [prefix+step]:new Uint8Array(1449435)});
  const sc=Buffer.from(zipSync(files(),{level:6}));
  const folder=mkdtempSync(path.join(tmpdir(),'cad-desktop-'));
  for(const [name,data] of Object.entries(files('battery-guides-cable-cut/'))){
    mkdirSync(path.dirname(path.join(folder,name)),{recursive:true});
    writeFileSync(path.join(folder,name),data);
  }
  const web=createServer(production({})).listen(0,'127.0.0.1');
  await new Promise(ok=>web.once('listening',ok));
  const site='http://127.0.0.1:'+web.address().port;
  const browser=await chromium.launch({channel:'chrome'});
  try{
    const ctx=await browser.newContext({viewport:{width:1440,height:900}});
    const errors=[];
    await ctx.route('**/*',async r=>{
      const req=r.request(),u=new URL(req.url());
      if(u.origin===site && u.pathname.startsWith('/api/cad/github/')){
        const action=u.pathname.split('/').pop(),q=req.postDataJSON();
        if(action==='session')return r.fulfill({json:{configured:true,dual:true,pilot:true,login:null}});
        if(action==='list')return r.fulfill({json:{repo:'Arrow-air/project-caribou',base_sha:base,pulls:[],
          designs:names.map(name=>({name,path:'pt1.5/cad/solidcraft/'+name+'.json'}))}});
        if(action==='read')return r.fulfill({json:{sha:q.sha,document:documentFor(q.name)}});
        if(action==='publish-options')return r.fulfill({json:{managed:'sign-in',pilot:true,credit:null,repo:'Arrow-air/cad-submissions-caribou',
          login:null,personal:{state:'connect',cla:null}}});
        errors.push('api '+action);return r.abort();
      }
      if(u.origin===site)return r.continue();
      return r.abort();
    });
    const p=await ctx.newPage();
    p.setDefaultTimeout(15000);
    p.on('pageerror',e=>errors.push(e.message));
    await p.goto(site+'/#/caribou/overview/cad',{waitUntil:'domcontentloaded'});
    const more=p.locator('details.more'), picker=more.locator('input[type=file]'), card=more.locator('section.desktop');
    await card.locator('button').waitFor({state:'attached'});
    // The page has read its drafts before it takes a file.
    await p.waitForFunction(()=>![...document.querySelectorAll('details.more button')]
      .find(b=>b.textContent.trim()==='Import desktop changes')?.disabled);
    // Each file: the refusal (or, for an accepted one, the geometry check) the person reads. Every
    // import clears the last message first, so the next one is a new element.
    async function outcome(act){
      await p.evaluate(()=>document.querySelector('.feedback.error')?.setAttribute('data-seen',''));
      await act();
      const fresh=p.locator('.feedback.error[role=alert]:not([data-seen])');
      await fresh.waitFor();
      return (await fresh.innerText()).trim();
    }
    const choose=(name,buffer,mimeType='application/octet-stream')=>outcome(()=>picker.setInputFiles({name,mimeType,buffer}));
    const geometry=/^The original geometry changed\. Download a fresh copy/;

    // ---- The picker: any file can be chosen; the content decides ----
    assert.equal(await picker.count(),1,'one desktop import on the page');
    assert.equal(await picker.getAttribute('accept'),null,'no file-type filter: a renamed .sc can be chosen');
    assert.equal(await more.evaluate(d=>d.open),false,'More ways starts folded');
    assert.equal(await choose('notes.txt',Buffer.from('Meeting notes'),'text/plain'),
      'This isn’t a SolidCraft design. Choose the .sc file you saved in SolidCraft.');
    assert.match(await choose('document.json',Buffer.from(documentFor('frame')),'application/json'),
      /^This is a JSON file, not a \.sc\. Choose the \.sc file you saved in SolidCraft\./);
    assert.match(await choose('Caribou-mounts-and-guides.zip',sc,'application/zip'),geometry,'renamed .zip');
    assert.match(await choose('Caribou-mounts-and-guides',sc),geometry,'no extension');
    assert.match(await choose('Caribou-mounts-and-guides.sc.zip',Buffer.from(zipSync({'Caribou-mounts-and-guides.sc':sc}))),geometry,'zipped');
    assert.match(await choose('battery-guides-cable-cut.zip',Buffer.from(zipSync(files('battery-guides-cable-cut/')))),geometry,'unzipped, zipped again');
    assert.match(await choose('two.zip',Buffer.from(zipSync({'a.sc':sc,'b.sc':sc}))),/^This ZIP holds 2 designs\. Choose just the \.sc file/);
    assert.match(await choose('deep.zip',Buffer.from(zipSync({'mid.zip':zipSync({'x.sc':sc})}))),/^The design is too deep in this ZIP/);
    console.log('PASS picker: no filter; renamed, extensionless, zipped and unzipped-then-zipped files are read by content to the geometry check; '+
      'text, JSON, two designs and a ZIP in a ZIP get their own refusal');

    // ---- Drop a file on the card: it opens, shows where it goes, and imports the same way ----
    await p.reload({waitUntil:'domcontentloaded'});
    await card.locator('button').waitFor({state:'attached'});
    await p.waitForFunction(()=>![...document.querySelectorAll('details.more button')]
      .find(b=>b.textContent.trim()==='Import desktop changes')?.disabled);
    assert.equal(await more.evaluate(d=>d.open),false);
    const transfer=await p.evaluateHandle(bytes=>{
      const data=new DataTransfer();
      data.items.add(new File([Uint8Array.from(atob(bytes),c=>c.charCodeAt(0))],'From Julius.zip',{type:'application/zip'}));
      return data;
    },sc.toString('base64'));
    await more.dispatchEvent('dragenter',{dataTransfer:transfer});
    await more.dispatchEvent('dragover',{dataTransfer:transfer});
    assert.equal(await more.evaluate(d=>d.open),true,'dragging files over the card opens it');
    await card.getByText('Drop it to import.').waitFor();
    assert.match(await outcome(()=>more.dispatchEvent('drop',{dataTransfer:transfer})),geometry,'dropped file');
    await card.getByText(/^You can also drop it here/).waitFor();
    console.log('PASS drop a file: the card opens and says "Drop it to import.", the dropped file is read by content');

    // ---- Drop the folder an unzipped .sc became (Chrome's own drag and drop, a real folder) ----
    const cdp=await ctx.newCDPSession(p);
    await card.scrollIntoViewIfNeeded();
    const box=await card.boundingBox();
    const at={x:box.x+box.width/2,y:box.y+box.height/2};
    const drag=type=>cdp.send('Input.dispatchDragEvent',{type,...at,
      data:{items:[],files:[path.join(folder,'battery-guides-cable-cut')],dragOperationsMask:1}});
    assert.match(await outcome(async()=>{await drag('dragEnter');await drag('dragOver');await drag('drop');}),geometry,'dropped folder');
    assert.deepEqual(errors,[]);
    console.log('PASS drop a folder: the unzipped .sc\'s files are read as the .sc');
    await ctx.close();
  }finally{await browser.close();web.closeAllConnections();web.close();rmSync(folder,{recursive:true,force:true});}
}
run().catch(e=>{console.error(e);process.exitCode=1;});
