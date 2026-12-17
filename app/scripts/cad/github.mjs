// The browser gateway and the agent use the same GitHub operations. No
// writable upstream ref, arbitrary path, merge, or git shell. Only the server can supply a scoped publication identity.
// Caribou (HASHED_PROJECTS) sections reference immutable geometry by hash: only existing
// sections change, with the base's geometry references kept (lib.mjs sectionRefs/sameGeometry).
// status/discuss: PR state, checks and conversation; a comment or review only on the
// head the person reviewed. Merging stays on GitHub under the repository's own rules.
// Pictures (review-pictures.mjs): a proposal's description can carry pictures of the change, and a
// comment images, both stored by the server's publisher (review-images.mjs), never by this module.
import { createHash } from 'node:crypto';
import { CAD_FOLDERS, CARIBOU_SECTIONS, GITHUB_PROJECTS, GITHUB_REPOS, HASHED_PROJECTS, sameGeometry, sectionRefs } from './lib.mjs';
import { COMMENT_IMAGE_LIMIT, readPictures } from './review-pictures.mjs';

// Each upstream repository's design folders (lib.mjs CAD_FOLDERS): new designs go in the first.
const FOLDERS = new Map(GITHUB_PROJECTS.map(p => [GITHUB_REPOS.get(p), CAD_FOLDERS.get(p)]));
const slug = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const limit = 8 * 1024 * 1024;
const hash = s => createHash('sha256').update(s).digest('hex');
function check(ok, message) { if (!ok) throw new Error(message); }
const refusal = (then) => (m) => Error('Caribou: ' + m + '. ' + then);
const existingOnly = 'Caribou accepts changes to existing sections only.';
function oid(s) { check(typeof s === 'string' && /^[0-9a-f]{40}$/.test(s), 'Expected a full commit SHA.'); return s; }
function number(n) { check(Number.isSafeInteger(n) && n > 0, 'Invalid pull request number.'); return n; }
// GitHub text is returned as plain strings and rendered as text. Links only to github.com.
const text = (s, n = 4000) => typeof s === 'string' ? s.slice(0, n) : '';
const who = u => typeof u?.login === 'string' ? u.login : 'ghost';
const web = u => typeof u === 'string' && u.startsWith('https://github.com/') ? u : null;
const when = s => typeof s === 'string' ? s.slice(0, 40) : null;
// comment: conversation comment; review: review comment; approve/request_changes: review verdict.
const VERDICTS = {comment: null, review: 'COMMENT', approve: 'APPROVE', request_changes: 'REQUEST_CHANGES'};
export const DISCUSS_EVENTS = Object.keys(VERDICTS);
function folders(repo) { const f = FOLDERS.get(repo); check(f?.length, 'Unknown CAD repository.'); return f; }
// Every place a design may live, preferred first. filename() is where a new one goes.
function candidates(repo, name) {
  check(typeof name === 'string' && name.length <= 80 && slug.test(name), 'Use a lowercase design name, e.g. sample-plate.');
  return folders(repo).map(folder => folder + name + '.json');
}
const filename = (repo, name) => candidates(repo, name)[0];
function asDesign(repo, path) {
  for (const folder of folders(repo)) {
    if (!path?.startsWith(folder) || !path.endsWith('.json')) continue;
    const name = path.slice(folder.length, -5);
    if (name.length <= 80 && slug.test(name)) return {name,path};
  }
}
function validate(text) {
  check(typeof text === 'string' && Buffer.byteLength(text) <= limit && text.isWellFormed(), 'Use up to 8 MiB of SolidCraft JSON.');
  let d;
  try { d = JSON.parse(text); } catch { throw Error('Invalid design JSON.'); }
  check(typeof d?.format === 'string' && /^solidcraft\/\d+$/.test(d.format) &&
    Array.isArray(d.features) && Array.isArray(d.params), 'Expected editable SolidCraft JSON, not a packaged .sc file.');
  return text;
}

// A pull request's author_association when the repository's checks wait for a maintainer's
// approval (project-caribou approves first-time contributors' workflow runs by hand).
const FIRST_PR = new Set(['FIRST_TIMER', 'FIRST_TIME_CONTRIBUTOR', 'NONE']);

// A proposal's pictures go before the engineering change summary, or after the person's own text:
// the first thing a reviewer sees after the description.
export function withPictures(text, section) {
  if (!section) return text;
  const at = text.search(/^### Engineering change summary$/m);
  if (at < 0) return (text.trim() ? text.trimEnd() + '\n\n' : '') + section;
  return text.slice(0, at) + section + '\n\n' + text.slice(at);
}

// attach: for a comment with images, stores them and returns their Markdown (the gateway supplies it
// from the publisher's image host); without it, a comment can't carry images.
export function githubCad({token, publication, fetchImpl = globalThis.fetch, attach} = {}) {
  async function api(path, {body, method, raw=false, missing=false, anon=false} = {}) {
    const headers = {Accept: raw ? 'application/vnd.github.raw+json' : 'application/vnd.github+json',
      'X-GitHub-Api-Version':'2022-11-28','User-Agent':'Arrow-shared-CAD'};
    const scoped=publication?.forkToken && (path==='/repos/'+publication.repo||path.startsWith('/repos/'+publication.repo+'/'));
    if (token && !anon) headers.Authorization = 'Bearer ' + (scoped?publication.forkToken:token);
    if (body) headers['Content-Type'] = 'application/json';
    let r;
    try {
      r = await fetchImpl('https://api.github.com' + path, {method:method || (body ? 'POST' : 'GET'), headers,
        body:body ? JSON.stringify(body) : undefined, redirect:'error', signal:AbortSignal.timeout(45000)});
    } catch { throw Error('GitHub did not respond. Check your fork and open PRs before retrying.'); }
    if (r.status === 404 && missing) return null;
    if (!r.ok) {
      const reason = r.headers.get('x-ratelimit-remaining') === '0' ? 'GitHub rate limit reached. Try later.' : ({
        401:'Reconnect your GitHub account.', 403:'GitHub denied access. Check the app installation and fork permissions.',
        404:'GitHub could not find this resource.', 409:'GitHub reported a revision conflict.',
        422:'GitHub declined the change. Check the fork, branch and open PRs before retrying.',
        429:'GitHub rate limit reached. Try later.'
      })[r.status] || 'GitHub operation failed.';
      throw Object.assign(Error(reason),{status:r.status});
    }
    if (raw) {
      const bytes = await r.arrayBuffer();
      check(bytes.byteLength <= limit, 'File is over the 8 MiB limit.');
      return new TextDecoder('utf-8',{fatal:true}).decode(bytes);
    }
    return r.json();
  }
  // Checks and commit statuses need permissions the CAD app does not request. Public
  // repositories answer anonymously; otherwise null, and the page links to GitHub.
  async function soft(path) {
    for (const anon of token ? [false, true] : [true]) {
      try { return await api(path, {anon}); }
      catch (e) { if (![401, 403, 404].includes(e.status) || /rate limit/.test(e.message)) return null; }
    }
    return null;
  }
  async function identity() {
    check(token, 'Connect GitHub to submit a design.');
    const {login,id} = await api('/user');
    check(typeof login === 'string' && /^[A-Za-z0-9-]+$/.test(login), 'Expected an individual GitHub account.');
    return {login,id};
  }
  async function user(){return (await identity()).login;}
  async function tree(repo,sha) {
    const result = await api('/repos/'+repo+'/git/trees/'+oid(sha)+'?recursive=1');
    check(!result.truncated, 'GitHub truncated the repository tree. Refusing an incomplete design listing.');
    return {tree:result.tree, treeSha:oid(result.sha)};
  }
  // refuse: set for Caribou (hash-referenced sections); the document must pass sectionRefs.
  // paths: where the design may be at this revision, preferred first (candidates()).
  async function readAt(repo,paths,sha,allowMissing=false,refuse=null) {
    const {tree:rows} = await tree(repo,sha);
    const path = paths.find(p=>rows.some(i=>i.path===p)) ?? paths[0];
    // A new design must not turn an existing file, symlink or submodule into a directory.
    const dirs = path.split('/').slice(0,-1).map((_,i,parts)=>parts.slice(0,i+1).join('/'));
    check(!rows.some(i=> dirs.includes(i.path) && i.type!=='tree'),
      'The design directory is not a regular Git tree. Review it on GitHub.');
    const entry = rows.find(i=>i.path===path);
    if (!entry && allowMissing) return {path,text:null};
    check(entry || !refuse, 'No section with that name at this revision. '+existingOnly);
    check(entry && entry.type==='blob' && entry.mode==='100644', 'Not a regular SolidCraft design at that revision.');
    check(entry.size<=limit,'File is over the 8 MiB limit.');
    const text = validate(await api('/repos/'+repo+'/git/blobs/'+oid(entry.sha),{raw:true}));
    if (refuse) sectionRefs(text, refuse, 'section at '+sha.slice(0,12));
    return {path,text};
  }
  const read = async (repo,path,sha,allowMissing=false,refuse=null) => (await readAt(repo,[path],sha,allowMissing,refuse)).text;
  function pull(repo,p) {
    check(Number.isSafeInteger(p.number) && p.number>0, 'Invalid pull request.');
    return {number:p.number,title:p.title,url:'https://github.com/'+repo+'/pull/'+p.number,head_sha:oid(p.head.sha)};
  }
  async function list(repo) {
    const root = '/repos/'+repo;
    const [base, prs] = await Promise.all([api(root+'/git/ref/heads/main'),api(root+'/pulls?state=open&base=main&per_page=100')]);
    const base_sha=oid(base.object.sha);
    const {tree:rows}=await tree(repo,base_sha);
    // A section in the preferred folder hides an older copy of the same name.
    const designs=[];
    for (const folder of folders(repo)) for (const i of rows) {
      const design=i.type==='blob' && i.mode==='100644' && i.path.startsWith(folder) && asDesign(repo,i.path);
      if (design && !designs.some(x=>x.name===design.name)) designs.push(design);
    }
    const pulls=prs.filter(p=>p.head.ref.startsWith('cad/')).map(p=>pull(repo,p));
    return {repo,base_sha,designs,pulls};
  }
  // The one design a pull request adds or changes on main: what this app can review.
  async function designOf(repo,p) {
    check(p.base.ref==='main' && p.changed_files===1, 'Use GitHub to review multi-file or non-main pull requests.');
    const compare=await api('/repos/'+repo+'/compare/'+oid(p.base.sha)+'...'+oid(p.head.sha)+'?per_page=1');
    const file=compare.files?.[0], design=asDesign(repo,file?.filename);
    check(compare.files?.length===1 && design && ['added','modified'].includes(file.status),
      'This is not a single added or modified SolidCraft design. Review it on GitHub.');
    return {compare,file,design};
  }
  async function review(repo,number,hashed=false,project) {
    check(Number.isSafeInteger(number) && number>0,'Invalid pull request number.');
    const p=await api('/repos/'+repo+'/pulls/'+number);
    const ref=pull(repo,p);
    const {compare,file,design}=await designOf(repo,p);
    check(!hashed || file.status==='modified', 'This pull request adds a Caribou section. '+existingOnly+' Review it on GitHub.');
    const base_sha=oid(compare.merge_base_commit.sha), refuse=hashed && refusal('Review it on GitHub.');
    const [before,after]=await Promise.all([read(repo,design.path,base_sha,file.status==='added',refuse),read(repo,design.path,ref.head_sha,false,refuse)]);
    if (hashed) sameGeometry(before,after,refuse,['base','pull request']);
    // Pictures of the change from the description, only those Arrow stored for this project.
    return {...ref,base_sha,name:design.name,path:design.path,before,after,pictures:readPictures(p.body,project)};
  }
  async function status(repo,n) {
    const root='/repos/'+repo, url='https://github.com/'+repo+'/pull/'+number(n);
    const p=await api(root+'/pulls/'+n);
    const head_sha=oid(p.head.sha);
    const [reviews,comments,runs,combined]=await Promise.all([
      soft(root+'/pulls/'+n+'/reviews?per_page=100'),
      soft(root+'/issues/'+n+'/comments?per_page=100'),
      soft(root+'/commits/'+head_sha+'/check-runs?per_page=100'),
      soft(root+'/commits/'+head_sha+'/status'),
    ]);
    const list=x=>Array.isArray(x)?x:null;
    return {
      number:n, url, title:text(p.title,300), author:who(p.user), draft:!!p.draft,
      state:p.merged_at?'merged':p.state==='open'?'open':'closed',
      head_sha, head_label:text(p.head?.label,200), base_ref:text(p.base?.ref,200),
      mergeable_state:typeof p.mergeable_state==='string'?p.mergeable_state:'unknown',
      changed_files:Number(p.changed_files)||0, commits:Number(p.commits)||0, updated_at:when(p.updated_at),
      links:{conversation:url, files:url+'/files', checks:url+'/checks', commits:url+'/commits'},
      reviews:list(reviews)?.map(r=>({user:who(r.user), state:text(r.state,40),
        commit_id:typeof r.commit_id==='string'?r.commit_id:null, current:r.commit_id===head_sha,
        submitted_at:when(r.submitted_at), url:web(r.html_url), body:text(r.body,2000)})) ?? null,
      comments:list(comments)?.map(c=>({user:who(c.user), body:text(c.body), created_at:when(c.created_at), url:web(c.html_url)})) ?? null,
      comments_total:Number(p.comments)||0,
      checks:list(runs?.check_runs)?.map(r=>({name:text(r.name,200), status:text(r.status,40),
        conclusion:r.conclusion?text(r.conclusion,40):null, url:web(r.html_url)})) ?? null,
      statuses:combined && list(combined.statuses) ? {state:text(combined.state,40),
        contexts:combined.statuses.map(s=>({context:text(s.context,200), state:text(s.state,40),
          description:text(s.description,300), url:web(s.target_url)}))} : null,
    };
  }
  // One comment or review on the head the person checked. No merge, no edits, no retries.
  // images: how many images the person attached (attach stores them once the PR checks out).
  async function discuss(repo,{number:n,head_sha,body='',event='comment',confirmLogin,images=0}) {
    number(n); oid(head_sha);
    check(Object.hasOwn(VERDICTS,event),'Choose one of: '+DISCUSS_EVENTS.join(', ')+'.');
    check(typeof body==='string' && body.length<=20000,'Comment exceeds 20,000 characters.');
    check(Number.isSafeInteger(images) && images>=0 && images<=COMMENT_IMAGE_LIMIT,'Attach up to '+COMMENT_IMAGE_LIMIT+' images.');
    check(!images || attach,'Images can’t be attached here. Comment on GitHub to add them.');
    check(body.trim() || images || event==='approve','Write a comment first.');
    const login=await user(), root='/repos/'+repo;
    check(confirmLogin===undefined || confirmLogin===login,'Your GitHub account changed. Reconnect and confirm again.');
    const p=await api(root+'/pulls/'+n);
    check(p.state==='open' && !p.merged_at,'This pull request is closed. Continue on GitHub.');
    check(p.head?.sha===head_sha,'New commits were pushed to this pull request. Reload it and check the latest head before posting.');
    check(!VERDICTS[event] || event==='review' || who(p.user).toLowerCase()!==login.toLowerCase(),
      'You cannot approve or request changes on your own pull request. Leave a comment instead.');
    let attached='';
    if(images){
      // Images go only on pull requests this app can review: one SolidCraft design.
      try{ await designOf(repo,p); }
      catch{ throw Error('Images can be attached only to pull requests Arrow can review here. Comment on GitHub instead.'); }
      attached=await attach(n);
    }
    const message=[body.trim(),attached].filter(Boolean).map(part=>part+'\n\n').join('')+'<sub>Arrow Shared CAD · reviewed at '+head_sha+'</sub>';
    let posted;
    try {
      posted=VERDICTS[event]
        ? await api(root+'/pulls/'+n+'/reviews',{body:{commit_id:head_sha,event:VERDICTS[event],body:message}})
        : await api(root+'/issues/'+n+'/comments',{body:{body:message}});
    } catch(e) {
      if(!e.status) throw Error('GitHub did not respond. Check the pull request on GitHub before posting again.');
      throw e;
    }
    check(!VERDICTS[event] || posted.commit_id===head_sha,'GitHub recorded the review on another commit. Check it on GitHub.');
    const after=await api(root+'/pulls/'+n).catch(()=>null);
    return {event,head_sha,url:web(posted.html_url)||'https://github.com/'+repo+'/pull/'+n,
      moved:!!after && after.head?.sha!==head_sha};
  }
  // A private organization App cannot write a personal fork. The contributor makes
  // one public commit in GitHub's web UI (or with Git). Read that fork anonymously;
  // use the App user token only for the upstream PR. No file contents in links.
  async function handoff(repo,{name,base_sha,document,branch,confirmLogin,expected_head,title,body=''},submit){
    const file=filename(repo,name);
    oid(base_sha);validate(document);
    check(typeof branch==='string' && /^cad\/[a-z0-9]+(?:-[a-z0-9]+)*$/.test(branch) && branch.length<=110,
      'Use a branch starting with cad/, followed by lowercase letters, numbers and hyphens.');
    if(submit){
      oid(expected_head);
      check(typeof title==='string' && title.trim() && title.length<=160 && !/[\r\n]/.test(title),'Enter a single-line PR title.');
      check(typeof body==='string' && body.length<=20000,'PR description exceeds 20,000 characters.');
    }
    const login=await user();
    check(login===confirmLogin,'Reconnect GitHub and check the account.');
    const root='/repos/'+repo, fork='/repos/'+login+'/'+repo.split('/')[1];
    const publicRead=(path,missing=false)=>api(fork+path,{anon:true,missing});
    const target=await publicRead('',true);
    check(target?.fork && target.private===false && target.parent?.full_name?.toLowerCase()===repo.toLowerCase() &&
      target.full_name?.toLowerCase()===fork.slice(7).toLowerCase() && target.owner?.login?.toLowerCase()===login.toLowerCase(),
      'Create a public fork in your personal account first. Keep the project name unchanged.');
    const ref='/git/ref/heads/'+branch;
    const found=await publicRead(ref,true);
    check(found?.object?.type==='commit','Branch not found. Commit the file on your fork and check the branch name.');
    const head=oid(found.object.sha);
    if(submit)check(expected_head===head,'The branch moved. Verify the change again.');
    const c=await publicRead('/commits/'+head);
    const changed=c.files?.[0];
    check(c.sha===head && c.parents?.length===1 && c.parents[0].sha===base_sha &&
      c.files?.length===1 && changed.filename===file && ['added','modified'].includes(changed.status),
      'Expected one commit from the current project revision changing only '+file+'. Sync your fork and use a new branch.');
    const rows=await publicRead('/git/trees/'+oid(c.commit.tree.sha)+'?recursive=1');
    const entry=rows.tree?.find(x=>x.path===file);
    check(!rows.truncated && entry && entry.type==='blob' && entry.mode==='100644' &&
      entry.sha===changed.sha && entry.size<=limit,'The design must be an ordinary JSON file under 8 MiB.');
    const actual=validate(await api(fork+'/git/blobs/'+oid(entry.sha),{anon:true,raw:true}));
    // The GitHub text editor may add a final newline. No other edits allowed.
    const trimEndLine=t=>t.replace(/\r?\n$/,'');
    check(trimEndLine(actual)===trimEndLine(document),'The file differs from this draft. Copy the exact design and check the branch.');
    const main=async()=>check((await api(root+'/git/ref/heads/main')).object.sha===base_sha,
      'Main moved. Refresh the draft and check the new base.');
    await main();
    const existing=await read(repo,file,base_sha,true);
    check(existing===null || trimEndLine(existing)!==trimEndLine(actual),'The design is unchanged.');
    if(!submit)return {head_sha:head,branch,path:file};
    const label=login+':'+branch;
    const open=await api(root+'/pulls?state=open&base=main&head='+encodeURIComponent(label));
    if(open.length){
      check(open.length===1 && open[0].head.sha===head,'An existing pull request changed. Check GitHub.');
      return {...pull(repo,open[0]),branch};
    }
    await main();
    check((await publicRead(ref)).object.sha===head,'The branch moved. Check it again.');
    const pr=await api(root+'/pulls',{body:{title:title.trim(),body,base:'main',head:label,maintainer_can_modify:false}});
    check(pr.head.sha===head && pr.base.sha===base_sha,'GitHub opened the PR on a changed revision. Review it on GitHub.');
    return {...pull(repo,pr),branch};
  }
  async function propose(repo,{name,base_sha,document,title,body='',confirmLogin},hashed=false) {
    const paths=candidates(repo,name);
    oid(base_sha); validate(document);
    const refuse=refusal('Nothing was committed.');
    if (hashed) sectionRefs(document,refuse);
    check(typeof title==='string' && title.trim() && title.length<=160 && !/[\r\n]/.test(title),'Enter a single-line PR title up to 160 characters.');
    check(typeof body==='string' && body.length<=20000,'PR description exceeds 20,000 characters.');
    const bot=!!publication?.forkToken;
    // A Caribou section must also exist at the base (checked below): the landing gear can be
    // proposed once it is on main.
    check(!publication || (publication.source && publication.id && (!hashed || CARIBOU_SECTIONS.includes(name))), 'Unsupported publication target.');
    const login=bot?publication.owner:await user(), root='/repos/'+repo;
    if(publication){
      check(login===publication.owner && login!=='', 'Account changed. Reconnect and review.');
      check(typeof publication.credit==='string' && publication.credit && !publication.credit.includes('\n'), 'Unsupported publication target.');
    }
    // Credit names come from publishing.mjs (an Arrow display name, an anonymous tag or a GitHub
    // login), never an email address; the commit says the same as the PR.
    const creditLine=publication?'Proposed by '+publication.credit+' via Arrow Shared CAD.':null;
    const message=title.trim()+(creditLine?'\n\n'+creditLine:'');
    // Pictures of the change: publication.pictures(head) stores them for the proposed commit and
    // returns their section. Best effort, like the label: the proposal stands without them.
    let pictures='';
    async function picturesFor(head){
      if(!publication?.pictures)return '';
      try{ const section=await publication.pictures(head); return typeof section==='string'?section:''; }
      catch{ return ''; }
    }
    // The PR description: the person's own text (with the pictures before the change summary), then
    // who proposed it and, for Arrow-path PRs, the CLA note and the hidden submitter marker. The 3D
    // review link joins once GitHub numbers the PR.
    function proposalBody(branch,review){
      if(!publication)return body;
      const footer=['---',creditLine];
      if(publication.note)footer.push(publication.note);
      if(review)footer.push('Review in 3D: '+review);
      const own=withPictures(body,pictures);
      let text=(own.trim()?own.trimEnd()+'\n\n':'')+footer.join('\n');
      if(publication.marker)text+='\n\n'+publication.marker(branch);
      return text;
    }
    // At most publication.openLimit.max open CAD PRs per person upstream, counted before any write.
    async function withinOpenLimit(){
      const limit=publication?.openLimit;
      if(!limit)return;
      let open=0;
      for(let page=1;page<=10;page++){
        const pulls=await api(root+'/pulls?state=open&base=main&per_page=100&page='+page);
        open+=pulls.filter(limit.mine).length;
        if(pulls.length<100)break;
      }
      check(open<limit.max,'You have '+open+' open CAD pull requests, the most Arrow takes from one person at a time. '+
        'Wait for a review or close one on GitHub, then propose this one.');
    }
    // Adds the review link to the PR this flow just opened. A PR found again after a lost response
    // gets it only if nobody has edited its description since.
    async function linked(pr,branch,fresh){
      const review=publication?.reviewUrl?publication.reviewUrl(pr.number):null;
      let added=false;
      if(review && (fresh || pr.body===proposalBody(branch,null))){
        try{
          await api(root+'/pulls/'+pr.number,{method:'PATCH',body:{body:proposalBody(branch,review)}});
          added=true;
        }catch{ /* The PR stands; the page shows the same link. */ }
      }
      return {...pull(repo,pr),branch,review_url:review,review_link:added||(!!review&&typeof pr.body==='string'&&pr.body.includes(review)),
        first_pr:FIRST_PR.has(pr.author_association),picture_count:(pictures.match(/!\[/g)||[]).length};
    }
    check(confirmLogin===undefined || confirmLogin===login,'Your GitHub account changed. Reconnect and confirm again.');
    async function checkBase() {
      check((await api(root+'/git/ref/heads/main')).object.sha===base_sha,'Main has moved. Save a copy and review the new base before proposing.');
    }
    await checkBase();
    const base=await api(root+'/git/commits/'+base_sha);
    // Change a section where it lives at the base: Caribou moved folders, so older bases differ.
    const {path,text:existing}=await readAt(repo,paths,base_sha,true,hashed && refuse);
    check(existing!==document,'This document is unchanged.');
    if (hashed) {
      // No new sections, and no publishing without a verified base: geometry references stay as on main.
      check(existing!==null,existingOnly+' Nothing was committed.');
      sameGeometry(existing,document,refuse);
    }
    const repoName=repo.split('/')[1];
    const fork='/repos/'+(publication?.repo||login+'/'+repoName);
    let target=await api(fork,{missing:true});
    if(publication) check(target?.id===publication.id && target.owner?.id===publication.ownerId &&
      target.parent?.id===publication.source && target.private===false && target.fork===true,
      'The selected fork does not match this project. Nothing was committed.');
    if (!target) {
      try {
        await api(root+'/forks',{body:{default_branch_only:true}});
      } catch(e) {
        if (e.status===403 && !e.message.includes('rate limit'))
          throw Error('Create your public fork on GitHub, grant the app access to that fork, and retry this draft.');
        throw e;
      }
      // Fork creation is asynchronous. Never fall back to writes on the upstream repo.
      target=await api(fork,{missing:true});
      check(target, 'GitHub is preparing your fork. Retry the same proposal shortly.');
    }
    check(target.fork && !target.private && target.parent?.full_name?.toLowerCase()===repo.toLowerCase() &&
      target.full_name?.toLowerCase()===fork.slice(7).toLowerCase() && target.owner?.login?.toLowerCase()===login.toLowerCase(),
      'The destination is not your public fork of this project. Nothing was committed.');
    const seed=bot?publication.actor+'\n'+base_sha+'\n'+document:base_sha+'\n'+document;
    const branch='cad/'+name+'-'+hash(seed).slice(0,16);
    const validatePull=p=>{
      if(publication)check(p?.head?.repo?.id===publication.id && p.head.ref===branch &&
        p?.base?.repo?.id===publication.source && p.base.ref==='main' && p.base.sha===base_sha,
        'GitHub returned a different PR or base. Review it on GitHub.');
    };
    const refPath=fork+'/git/ref/heads/'+branch;
    const ref=await api(refPath,{missing:true});
    let head_sha;
    if (ref) {
      // A lost response can leave a perfectly good branch. Reuse only an
      // exact single-commit, single-file change, never advance or reset it.
      head_sha=oid(ref.object.sha);
      const c=await api(fork+'/commits/'+head_sha);
      check(c.parents.length===1 && c.parents[0].sha===base_sha && c.files?.length===1 &&
        c.files[0].filename===path && await read(fork.slice(7),path,head_sha)===document,
        'The proposal branch has changed. Inspect it on GitHub.');
      pictures=await picturesFor(head_sha);
      const open=await api(root+'/pulls?state='+(publication?'all':'open')+'&base=main&head='+encodeURIComponent(login+':'+branch));
      if(open.length) {
        validatePull(open[0]);
        check(open.length===1 && open[0].head.sha===head_sha && (!publication||open[0].state==='open'),'Existing PR changed or closed. Inspect it on GitHub.');
        return linked(open[0],branch,false);
      }
      // The branch is there but its PR was never opened.
      await withinOpenLimit();
    } else {
      if(publication){
        await checkBase();
        const prior=await api(root+'/pulls?state=all&base=main&head='+encodeURIComponent(login+':'+branch));
        check(prior.length===0,'A previous proposal exists. Check the pull request list.');
      }
      await withinOpenLimit();
      const blob=await api(fork+'/git/blobs',{body:{content:Buffer.from(document).toString('base64'),encoding:'base64'}});
      const updated=await api(fork+'/git/trees',{body:{base_tree:oid(base.tree.sha),tree:[{path,mode:'100644',type:'blob',sha:oid(blob.sha)}]}});
      const created=await api(fork+'/git/commits',{body:{message,tree:oid(updated.sha),parents:[base_sha]}});
      head_sha=oid(created.sha);
      if(publication)await checkBase();
      await api(fork+'/git/refs',{body:{ref:'refs/heads/'+branch,sha:head_sha}});
      pictures=await picturesFor(head_sha);
    }
    await checkBase();
    check((await api(refPath)).object.sha===head_sha,'Your fork changed. Review the branch on GitHub.');
    if(publication){
      const saved=await read(fork.slice(7),path,head_sha);
      check(saved===document,'GitHub returned different design bytes. Inspect the fork.');
      await checkBase();
      check((await api(refPath)).object.sha===head_sha,'The fork changed before opening the PR.');
    }
    const pr=await api(root+'/pulls',{body:{title:title.trim(),body:proposalBody(branch,null),base:'main',head:login+':'+branch,
      ...(bot?{head_repo:publication.repo.split('/')[1]}:{}),maintainer_can_modify:false}});
    validatePull(pr);
    check(pr.head.sha===head_sha,'GitHub opened a PR with a different head. Review it directly on GitHub.');
    return linked(pr,branch,true);
  }
  return {user, identity, async call(action,args={}) {
    const repo=GITHUB_REPOS.get(args?.project), hashed=HASHED_PROJECTS.has(args?.project);
    check(repo,'Expected one of: '+GITHUB_PROJECTS.join(', ')+'.');
    switch(action) {
      case 'list':return list(repo);
      case 'read':{
        const sha=oid(args.sha);
        const {path,text}=await readAt(repo,candidates(repo,args.name),sha,false,hashed && refusal('Review it on GitHub.'));
        return {path,sha,document:text};
      }
      case 'review':return review(repo,args.number,hashed,args.project);
      case 'status':return status(repo,args.number);
      case 'discuss':return discuss(repo,args);
      case 'verify-fork':
      case 'submit-fork':
        check(!hashed,'Private Caribou sections are not available in this workflow.');
        return handoff(repo,args,action==='submit-fork');
      case 'propose':return propose(repo,args,hashed);
      default:throw Error('Unsupported CAD operation.');
    }
  }};
}
