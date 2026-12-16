// Local drafts outlive reloads, GitHub sign-in and closed tabs: one per project, in this
// browser's IndexedDB, until published or discarded. Nothing here leaves the device.
// Unsent review comments sit in sessionStorage for the tab (they survive the sign-in round trip).

export interface StoredDraft {
  revision?: string; version: 1; project: string; repo: string; name: string; base_sha: string;
  before: string | null; document: string; title: string; body: string; summary: boolean; saved_at: number;
}

const DB = 'arrow-cad-github', STORE = 'drafts';
let opening: Promise<IDBDatabase> | undefined;
function db() {
  opening ??= new Promise<IDBDatabase>((ok, fail) => {
    if (typeof indexedDB === 'undefined') return fail(Error('no storage'));
    const r = indexedDB.open(DB, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(STORE);
    r.onsuccess = () => ok(r.result);
    r.onerror = () => fail(r.error || Error('no storage'));
    r.onblocked = () => fail(Error('storage busy'));
  }).catch(e => { opening = undefined; throw e; });
  return opening;
}
function valid(d: any, project: string): StoredDraft | null {
  const text = (v: unknown, n: number) => typeof v === 'string' && v.length <= n;
  if (!d || d.version !== 1 || d.project !== project || !text(d.repo, 200) || !text(d.title, 160) || !text(d.body, 20000) ||
      typeof d.name !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(d.name) || d.name.length > 80 ||
      typeof d.base_sha !== 'string' || !/^[0-9a-f]{40}$/.test(d.base_sha) ||
      typeof d.document !== 'string' || !(d.before === null || typeof d.before === 'string')) return null;
  return { ...d, summary: d.summary !== false, saved_at: Number(d.saved_at) || 0 };
}

type Content = Omit<StoredDraft,'version'|'saved_at'|'revision'>;
export class DraftConflict extends Error {
  constructor(){ super('Another tab changed or removed the draft. This copy has not overwritten it.'); }
}
function revision() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), b=>b.toString(16).padStart(2,'0')).join('');
}

// All reads and conditional writes, including upgrading an old unstamped draft,
// run in a single transaction. An older tab cannot update, resurrect or delete a
// newer record, even when the name and millisecond timestamp happen to match.
type Change = {type:'load'} | {type:'remove'; expected:string} |
  {type:'save'; expected:string|null; data:Content};
async function change(project:string, op:Change):Promise<StoredDraft|null> {
  const database=await db();
  return new Promise((resolve,reject)=>{
    const tx=database.transaction(STORE,'readwrite');
    const store=tx.objectStore(STORE);
    const read=store.get(project);
    let result:StoredDraft|null=null;
    tx.oncomplete=()=>resolve(result);
    tx.onabort=()=>reject(tx.error || Error('Storage unavailable'));
    read.onsuccess=()=>{
      try {
        const current=valid(read.result,project);
        if(op.type==='load'){
          result=current;
          if(current && !current.revision){
            current.revision=revision();
            store.put(current,project);
          }
          return;
        }
        if(op.expected===null ? read.result!==undefined : !op.expected || current?.revision!==op.expected)
          throw new DraftConflict();
        if(op.type==='remove')store.delete(project);
        else {
          result={...op.data,version:1,saved_at:Date.now(),revision:revision()};
          store.put(result,project);
        }
      } catch(e) { reject(e);tx.abort(); }
    };
  });
}

export const loadDraft=(project:string)=>change(project,{type:'load'});
export async function saveDraft(data:Content, expected:string|null) {
  return (await change(data.project,{type:'save',data,expected}))!.revision!;
}
export async function addDraft(data:Content) {
  try { return await saveDraft(data,null); }
  catch(e) {
    if(e instanceof DraftConflict)throw Error('Check for a draft in another tab. Download your changes before reopening the saved draft.');
    throw Error('Cannot save in this browser. Download a copy and check site storage.');
  }
}
export const dropDraft=(project:string,expected:string)=>change(project,{type:'remove',expected});

const noteKey = (project: string, pr: number) => 'arrow.cad.note.' + project + '.' + pr;
export function loadNote(project: string, pr: number) {
  try { return sessionStorage.getItem(noteKey(project, pr)) || ''; } catch { return ''; }
}
export function saveNote(project: string, pr: number, text: string) {
  try { if (text) sessionStorage.setItem(noteKey(project, pr), text); else sessionStorage.removeItem(noteKey(project, pr)); } catch { /* tab only */ }
}
