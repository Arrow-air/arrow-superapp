// Local drafts outlive reloads, GitHub sign-in and closed tabs: one per project, in this
// browser's IndexedDB, until published or discarded. Nothing here leaves the device.
// Unsent review comments sit in sessionStorage for the tab (they survive the sign-in round trip).

export interface StoredDraft {
  version: 1; project: string; repo: string; name: string; base_sha: string;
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
async function run<T>(mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest | undefined): Promise<T | undefined> {
  const d = await db();
  return new Promise((ok, fail) => {
    const t = d.transaction(STORE, mode);
    const req = fn(t.objectStore(STORE));
    t.oncomplete = () => ok(req?.result as T | undefined);
    t.onerror = () => fail(t.error || Error('Draft not saved'));
    t.onabort = () => fail(t.error || Error('Draft not saved'));
  });
}
function valid(d: any, project: string): StoredDraft | null {
  const text = (v: unknown, n: number) => typeof v === 'string' && v.length <= n;
  if (!d || d.version !== 1 || d.project !== project || !text(d.repo, 200) || !text(d.title, 160) || !text(d.body, 20000) ||
      typeof d.name !== 'string' || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(d.name) || d.name.length > 80 ||
      typeof d.base_sha !== 'string' || !/^[0-9a-f]{40}$/.test(d.base_sha) ||
      typeof d.document !== 'string' || !(d.before === null || typeof d.before === 'string')) return null;
  return { ...d, summary: d.summary !== false, saved_at: Number(d.saved_at) || 0 };
}

/** The saved draft for this project, or null. Unreadable storage counts as no draft. */
export async function loadDraft(project: string) {
  try { return valid(await run('readonly', s => s.get(project)), project); } catch { return null; }
}
/** Saves the draft; false if this browser cannot keep it (private mode, quota, blocked). */
export async function saveDraft(d: Omit<StoredDraft, 'version' | 'saved_at'>) {
  try { await run('readwrite', s => s.put({ ...d, version: 1, saved_at: Date.now() }, d.project)); return true; }
  catch { return false; }
}
// Atomic insert: another tab can create a draft during a desktop import or web edit.
export async function addDraft(d: Omit<StoredDraft,'version'|'saved_at'>) {
  try {
    await run('readwrite',s=>s.add({ ...d, version:1, saved_at:Date.now() }, d.project));
  } catch {
    throw Error('Could not save a new draft. Check for a draft in another tab or allow browser storage, then retry.');
  }
}
export async function dropDraft(project: string) {
  try { await run('readwrite', s => s.delete(project)); } catch { /* nothing kept */ }
}

const noteKey = (project: string, pr: number) => 'arrow.cad.note.' + project + '.' + pr;
export function loadNote(project: string, pr: number) {
  try { return sessionStorage.getItem(noteKey(project, pr)) || ''; } catch { return ''; }
}
export function saveNote(project: string, pr: number, text: string) {
  try { if (text) sessionStorage.setItem(noteKey(project, pr), text); else sessionStorage.removeItem(noteKey(project, pr)); } catch { /* tab only */ }
}
