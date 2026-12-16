// Shared CAD drafts: one per section (project + section name), several per project, kept until
// published or discarded (d-70466). Signed in, a draft is kept privately on the person's Arrow
// account (table sa_cad_drafts: owner-only, design JSON only, imported geometry stays referenced
// by hash) and opens on any device. Signed out, or while the account can't be reached, it's kept
// in this browser's IndexedDB, as before; signed in, browser drafts can be moved to the account.
// GitHub stays the design history: a draft is not a revision, and nothing here is public until a
// pull request is opened from it.
// Unsent review comments sit in sessionStorage for the tab (they survive the sign-in round trip).
import type { SupabaseClient } from '@supabase/supabase-js';

export type Where = 'account' | 'browser';

/** What a draft holds. */
export interface Content {
  project: string; repo: string; name: string; base_sha: string;
  before: string | null; document: string; title: string; body: string; summary: boolean;
}
/** A saved draft as listed: `key` names it in its store (project/name), `revision` is the copy's. */
export interface Listed {
  key: string; where: Where; project: string; name: string; title: string; revision: string; saved_at: number;
  /** Only on a browser copy made in place of an account draft while the account couldn't take
   * it: the account revision it continues from (null: the draft isn't on the account yet). */
  account_revision?: string | null;
}
export interface StoredDraft extends Content, Listed {}

/** Where drafts are kept: the account (sa_cad_drafts) or this browser (IndexedDB). */
export interface DraftStore {
  readonly where: Where;
  /** A project's drafts, newest first, without their text. */
  list(project: string): Promise<Listed[]>;
  load(key: string): Promise<StoredDraft | null>;
  revisionOf(key: string): Promise<string | null>;
  /** Saves over the revision `expected` (null: a new draft). When the stored copy isn't that
   * revision (changed, removed, or already there), throws DraftConflict and writes nothing. */
  save(data: Content & { account_revision?: string | null }, expected: string | null, key?: string): Promise<Listed>;
  /** Discards the copy at revision `expected`; any other revision throws DraftConflict. */
  remove(key: string, expected: string): Promise<void>;
}

export class DraftConflict extends Error {
  constructor(){ super('Another tab changed or removed the draft. This copy has not overwritten it.'); }
}
/** The account couldn't take a draft: unreachable or signed out ('offline'), or it refused this
 * one ('full', 'too-large', 'refused'). The message is for the person. */
export class AccountError extends Error {
  reason: 'offline' | 'full' | 'too-large' | 'refused';
  constructor(reason: AccountError['reason'], message: string){ super(message); this.reason = reason; }
}

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const draftKey = (project: string, name: string) => project + '/' + name;
const keyParts = (key: string) => { const [project, name = ''] = key.split('/'); return { project, name }; };

function valid(d: any, project: string): boolean {
  const text = (v: unknown, n: number) => typeof v === 'string' && v.length <= n;
  return !!d && d.project === project && text(d.repo, 200) && text(d.title, 160) && text(d.body, 20000) &&
    typeof d.name === 'string' && SLUG.test(d.name) && d.name.length <= 80 &&
    typeof d.base_sha === 'string' && /^[0-9a-f]{40}$/.test(d.base_sha) &&
    typeof d.document === 'string' && (d.before === null || typeof d.before === 'string');
}
export const contentOf = (d: Content): Content => ({ project: d.project, repo: d.repo, name: d.name, base_sha: d.base_sha,
  before: d.before, document: d.document, title: d.title, body: d.body, summary: d.summary });
const listedOf = (d: Listed): Listed => ({ key: d.key, where: d.where, project: d.project, name: d.name, title: d.title,
  revision: d.revision, saved_at: d.saved_at, ...(d.account_revision !== undefined ? { account_revision: d.account_revision } : {}) });

// ---- This browser: IndexedDB, one record per section under project/name ------------------------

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
function newRevision() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, '0')).join('');
}
interface BrowserRecord extends Content { version: 1; revision?: string; saved_at: number; account_revision?: string | null }
function record(d: any, project: string): BrowserRecord | null {
  if (!d || d.version !== 1 || !valid(d, project)) return null;
  const account_revision = typeof d.account_revision === 'string' || d.account_revision === null ? d.account_revision : undefined;
  return { ...contentOf(d), version: 1, summary: d.summary !== false, saved_at: Number(d.saved_at) || 0,
    ...(typeof d.revision === 'string' && d.revision ? { revision: d.revision } : {}),
    ...(account_revision !== undefined ? { account_revision } : {}) };
}
const fromRecord = (r: BrowserRecord, key: string): StoredDraft =>
  ({ ...contentOf(r), key, where: 'browser', revision: r.revision!, saved_at: r.saved_at,
    ...(r.account_revision !== undefined ? { account_revision: r.account_revision } : {}) });

// All reads and conditional writes of one call run in a single transaction, so an older tab
// can't update, resurrect or delete a newer record. `body` queues the requests and returns what
// the call resolves to once they're done; `fail` aborts the transaction with that error.
async function inStore<T>(mode: IDBTransactionMode,
    body: (store: IDBObjectStore, fail: (e: unknown) => void) => () => T): Promise<T> {
  const database = await db();
  return new Promise<T>((resolve, reject) => {
    const tx = database.transaction(STORE, mode);
    let failure: unknown;
    const result = body(tx.objectStore(STORE), e => { failure = e; tx.abort(); });
    tx.oncomplete = () => resolve(result());
    tx.onabort = () => reject(failure ?? tx.error ?? Error('Storage unavailable'));
  });
}

export function browserStore(): DraftStore {
  // Reads one record; an unstamped one from before revisions gets its first revision.
  const loaded = (key: string) => inStore<StoredDraft | null>('readwrite', store => {
    const read = store.get(key);
    let found: StoredDraft | null = null;
    read.onsuccess = () => {
      const r = record(read.result, keyParts(key).project);
      if (!r) return;
      if (!r.revision) { r.revision = newRevision(); store.put(r, key); }
      found = fromRecord(r, key);
    };
    return () => found;
  });
  return {
    where: 'browser',
    list: project => inStore('readwrite', store => {
      const keys = store.getAllKeys(), values = store.getAll();
      const found: Listed[] = [];
      values.onsuccess = () => {
        const entries = keys.result.map((k, i) => [String(k), values.result[i]] as const);
        const taken = new Set(entries.map(([k]) => k));
        for (const [key, value] of entries) {
          const r = record(value, keyParts(key).project);
          if (!r || r.project !== project) continue;
          let at = key;
          // Saved when drafts were one per project, under the project alone: it moves under its
          // section when that's free; otherwise it stays where it is and is listed from there.
          if (key === project && !taken.has(draftKey(project, r.name))) {
            at = draftKey(project, r.name);
            taken.add(at);
            store.delete(key);
          } else if (key !== project && key !== draftKey(project, r.name)) continue;
          if (at !== key || !r.revision) {
            r.revision ||= newRevision();
            store.put(r, at);
          }
          found.push(listedOf(fromRecord(r, at)));
        }
      };
      return () => found.sort((a, b) => b.saved_at - a.saved_at);
    }),
    load: loaded,
    revisionOf: async key => (await loaded(key))?.revision ?? null,
    save: (data, expected, key = draftKey(data.project, data.name)) => inStore('readwrite', (store, fail) => {
      const read = store.get(key);
      let saved: Listed | undefined;
      read.onsuccess = () => {
        try {
          const current = record(read.result, data.project);
          if (expected === null ? read.result !== undefined : !expected || current?.revision !== expected)
            throw new DraftConflict();
          const next: BrowserRecord = { ...contentOf(data), version: 1, saved_at: Date.now(), revision: newRevision(),
            ...(data.account_revision !== undefined ? { account_revision: data.account_revision } : {}) };
          store.put(next, key);
          saved = listedOf(fromRecord(next, key));
        } catch (e) { fail(e); }
      };
      return () => saved!;
    }),
    remove: (key, expected) => inStore('readwrite', (store, fail) => {
      const read = store.get(key);
      read.onsuccess = () => {
        try {
          if (!expected || record(read.result, keyParts(key).project)?.revision !== expected) throw new DraftConflict();
          store.delete(key);
        } catch (e) { fail(e); }
      };
      return () => undefined;
    }),
  };
}

// ---- The Arrow account: sa_cad_drafts through the app's Supabase client ------------------------
// Row security shows each person only their own drafts. The server keeps the revision: an update
// names the revision it read, plus one, and fails on any other (20261216120000_sa_cad_drafts.sql).

const LISTED = 'project,name,title,revision,updated_at';
const FULL = LISTED + ',repo,base_sha,before,document,body,summary';
type Row = Content & { revision: number | string; updated_at: string };
type Answer = { data: unknown; error: { code?: string; message?: string } | null; status: number };

function fromRow(row: Row, full: boolean): StoredDraft | Listed | null {
  if (!row || typeof row.project !== 'string' || !SLUG.test(row.name ?? '') || !/^\d+$/.test(String(row.revision))) return null;
  const listed: Listed = { key: draftKey(row.project, row.name), where: 'account', project: row.project, name: row.name,
    title: typeof row.title === 'string' ? row.title : '', revision: String(row.revision), saved_at: Date.parse(row.updated_at) || 0 };
  if (!full) return listed;
  return valid(row, row.project) ? { ...contentOf(row), summary: row.summary !== false, ...listed } : null;
}
// Postgres error codes from the table's rules come first: PostgREST answers a stale revision and
// the 20-draft limit with HTTP 500. Anything not recognised counts as unreachable, so a missing
// table, an expired sign-in or a network failure all leave the text in this browser.
function failure(error: Answer['error'], status: number): Error {
  const code = error?.code ?? '', message = error?.message ?? '';
  if (code === '40001' || code === '23505') return new DraftConflict();
  if (code === '54000') return new AccountError('full', 'Your Arrow account already keeps 20 drafts.');
  if (code === '23514' && /_size\b/.test(message))
    return new AccountError('too-large', 'This draft is larger than 2 MiB, the most an Arrow account keeps per draft.');
  if (code === '23514' || (code && status === 400)) return new AccountError('refused', "Your Arrow account didn't accept this draft.");
  return new AccountError('offline', "Couldn't reach your Arrow account.");
}

export function accountStore(client: Pick<SupabaseClient, 'from'>, timeoutMs = 10000): DraftStore {
  const table = () => client.from('sa_cad_drafts');
  const signal = () => AbortSignal.timeout(timeoutMs);
  async function ask(query: PromiseLike<unknown>): Promise<unknown> {
    let answer: Answer;
    try { answer = await query as Answer; }
    catch { throw new AccountError('offline', "Couldn't reach your Arrow account."); }
    if (answer.error) throw failure(answer.error, answer.status);
    return answer.data;
  }
  const revision = (expected: string) => {
    if (!/^\d+$/.test(expected)) throw new DraftConflict();
    return Number(expected);
  };
  async function one(key: string, columns: string) {
    const { project, name } = keyParts(key);
    return await ask(table().select(columns).eq('project', project).eq('name', name).abortSignal(signal()).maybeSingle()) as Row | null;
  }
  return {
    where: 'account',
    async list(project) {
      const rows = await ask(table().select(LISTED).eq('project', project).order('updated_at', { ascending: false })
        .abortSignal(signal())) as Row[] | null;
      return (rows ?? []).map(row => fromRow(row, false)).filter((d): d is Listed => !!d);
    },
    async load(key) {
      const row = await one(key, FULL);
      return row ? fromRow(row, true) as StoredDraft | null : null;
    },
    async revisionOf(key) {
      const row = await one(key, 'revision');
      return row ? String(row.revision) : null;
    },
    async save(data, expected) {
      const { project, name, ...rest } = contentOf(data);
      const rows = expected === null
        ? await ask(table().insert({ project, name, ...rest }).select(LISTED).abortSignal(signal())) as Row[] | null
        : await ask(table().update({ ...rest, revision: revision(expected) + 1 })
            .eq('project', project).eq('name', name).eq('revision', revision(expected)).select(LISTED).abortSignal(signal())) as Row[] | null;
      // No row back: the draft is gone or at another revision.
      const saved = rows?.length === 1 ? fromRow(rows[0], false) : null;
      if (!saved) throw new DraftConflict();
      return saved;
    },
    async remove(key, expected) {
      const { project, name } = keyParts(key);
      const rows = await ask(table().delete().eq('project', project).eq('name', name).eq('revision', revision(expected))
        .select('revision').abortSignal(signal())) as unknown[] | null;
      if (rows?.length !== 1) throw new DraftConflict();
    },
  };
}

// ---- One page's drafts ---------------------------------------------------------------------------

/** Where a save went, and why, when an account draft had to stay in this browser. */
export interface Saved { where: Where; saved_at: number; note: string }
/** A section with a different draft on the account and in this browser: neither overwrites the other. */
export interface Clash { name: string; account: Listed; browser: Listed }
export interface Move { moved: number; clashes: Clash[]; left: number; note: string }

const BROWSER_FAILED = 'Cannot save in this browser. Download a copy and check site storage.';
const NOT_SAVED = 'Not saved: this browser blocks local storage. Download a copy.';
const NEITHER = "Not saved: neither your Arrow account nor this browser's storage can be reached. Download a copy.";
const keptHere = (e: AccountError) => e.reason === 'offline'
  ? e.message + ' Saved in this browser for now.' : e.message + ' Saved in this browser instead.';

/**
 * The drafts one page works with: the account's while signed in (`account`), and this browser's.
 * `open` is the draft open in the page, as this tab last saved or read it: a stale tab can't
 * overwrite or discard a newer copy (DraftConflict). An account draft whose save the account
 * can't take is kept in this browser instead, and later saves try the account again.
 */
export class CadDrafts {
  readonly browser: DraftStore;
  account: DraftStore | null = null;
  open: { key: string; where: Where; revision: string; account_revision?: string | null } | null = null;
  constructor(browser: DraftStore) { this.browser = browser; }

  /** A project's drafts, newest first: the account's (when signed in and reachable) and this
   * browser's. Each error says why that store's drafts are missing. */
  async list(project: string): Promise<{ drafts: Listed[]; accountError: string; browserError: string }> {
    const [account, browser] = await Promise.allSettled([this.account ? this.account.list(project) : [], this.browser.list(project)]);
    const drafts = [...(account.status === 'fulfilled' ? account.value : []), ...(browser.status === 'fulfilled' ? browser.value : [])];
    return { drafts: drafts.sort((a, b) => b.saved_at - a.saved_at),
      accountError: account.status === 'rejected' ? (account.reason instanceof AccountError ? account.reason.message : "Couldn't reach your Arrow account.") : '',
      browserError: browser.status === 'rejected' ? 'Browser storage unavailable.' : '' };
  }
  /** Opens a listed draft in the page: its full text, from where it's kept. Null when it's gone. */
  async load(item: Listed): Promise<StoredDraft | null> {
    const draft = await this.storeOf(item.where).load(item.key);
    this.open = draft && { key: draft.key, where: draft.where, revision: draft.revision,
      ...(draft.account_revision !== undefined ? { account_revision: draft.account_revision } : {}) };
    return draft;
  }
  close() { this.open = null; }

  /** Saves a new draft of a section and opens it: on the account while signed in, unless the
   * account can't take it (the note says why); otherwise in this browser. */
  async add(data: Content): Promise<Saved> {
    if (this.account) {
      try { return this.opened(await this.account.save(contentOf(data), null), ''); }
      catch (e) {
        if (e instanceof DraftConflict) throw Error('Your account already has a draft of this section. Open it from Your drafts.');
        if (!(e instanceof AccountError)) throw e;
        return this.opened(await this.addHere({ ...contentOf(data), account_revision: null }), keptHere(e), null);
      }
    }
    return this.opened(await this.addHere(contentOf(data)), '');
  }
  /** Saves the open draft over the revision this tab last saw (no open draft: a new one). */
  async save(data: Content): Promise<Saved> {
    const open = this.open;
    if (!open) return this.add(data);
    if (open.where === 'account') {
      try { return this.opened(await this.need().save(contentOf(data), open.revision), ''); }
      catch (e) {
        if (!(e instanceof AccountError)) throw e;
        return this.keepHere(data, open.revision, keptHere(e));
      }
    }
    let note = '';
    // Kept here in place of an account draft: the account first, when it's back.
    if (open.account_revision !== undefined && this.account) {
      try {
        const saved = await this.account.save(contentOf(data), open.account_revision);
        await this.browser.remove(open.key, open.revision).catch(() => {});
        return this.opened(saved, '');
      } catch (e) {
        if (e instanceof DraftConflict) {
          // Changed on the account since: this copy stays a draft of its own, listed beside it.
          delete open.account_revision;
          note = 'Your account has a different version of this draft. This one is saved in this browser.';
        } else if (e instanceof AccountError) note = keptHere(e);
        else throw e;
      }
    } else if (open.account_revision !== undefined) note = 'Saved in this browser until you sign in again.';
    let saved: Listed;
    try {
      saved = await this.browser.save({ ...contentOf(data), ...(open.account_revision !== undefined ?
        { account_revision: open.account_revision } : {}) }, open.revision, open.key);
    } catch (e) {
      if (e instanceof DraftConflict) throw e;
      throw Error(note ? NEITHER : NOT_SAVED);
    }
    return this.opened(saved, note, open.account_revision);
  }
  /** Keeps the open account draft's unsaved text in this browser without trying the account
   * (signed out, or another account signed in). */
  rescue(data: Content) {
    const open = this.open;
    if (!open || open.where !== 'account') throw Error('No account draft is open.');
    return this.keepHere(data, open.revision, 'Signed out before this draft reached your account. Saved in this browser.');
  }
  /** Whether the open draft's saved copy is still the one this tab last saved or read. Throws
   * when that can't be checked: a failed check never authorizes a write. */
  async current(): Promise<boolean> {
    const open = this.open;
    if (!open) return false;
    return await this.storeOf(open.where).revisionOf(open.key) === open.revision;
  }
  /** Discards the open draft (published or discarded): its copy at the revision this tab last
   * saw, and the account copy it stood in for, if any. */
  async drop(): Promise<void> {
    const open = this.open;
    if (!open) return;
    await this.storeOf(open.where).remove(open.key, open.revision);
    this.open = null;
    if (open.account_revision && this.account) await this.account.remove(open.key, open.account_revision).catch(() => {});
  }
  /** Discards a listed draft that isn't open. */
  discard(item: Listed) { return this.storeOf(item.where).remove(item.key, item.revision); }

  /** Moves this browser's drafts of a project to the account. Each leaves this browser only after
   * the account confirms it. A section with a different draft already on the account is a clash:
   * neither is overwritten, and the person chooses which to keep (keep). */
  async move(project: string): Promise<Move> {
    const account = this.need();
    const there = new Map((await account.list(project)).map(d => [d.name, d]));
    const result: Move = { moved: 0, clashes: [], left: 0, note: '' };
    const here = await this.browser.list(project);
    for (const [i, item] of here.entries()) {
      const draft = await this.browser.load(item.key);
      if (!draft) continue;
      const theirs = there.get(draft.name);
      // A copy kept here while the account was unreachable, its account copy unchanged since,
      // continues that copy; any other draft of the same section clashes with it.
      if (theirs && draft.account_revision !== theirs.revision) {
        result.clashes.push({ name: draft.name, account: theirs, browser: listedOf(draft) });
        continue;
      }
      try {
        const saved = await account.save(contentOf(draft), theirs ? theirs.revision : null);
        await this.browser.remove(draft.key, draft.revision).catch(() => {});
        if (this.open?.where === 'browser' && this.open.key === draft.key) this.open = { key: saved.key, where: 'account', revision: saved.revision };
        result.moved++;
      } catch (e) {
        if (e instanceof DraftConflict) {
          const now = (await account.list(project)).find(d => d.name === draft.name);
          if (now) result.clashes.push({ name: draft.name, account: now, browser: listedOf(draft) });
          else result.left++;
        } else if (e instanceof AccountError) {
          result.note = e.message;
          // Unreachable: this one and the rest stay here. Refused: only this one does.
          if (e.reason === 'offline') { result.left += here.length - i; break; }
          result.left++;
        } else throw e;
      }
    }
    return result;
  }
  /** Settles a clash: keeps one copy, on the account, and discards the other. Download the other
   * first (otherOf). Either copy changing in the meantime throws DraftConflict and changes nothing.
   * When the page had the discarded or replaced copy open, `open` becomes null: reopen the kept one. */
  async keep(clash: Clash, keep: Where): Promise<void> {
    const account = this.need();
    if (keep === 'browser') {
      const draft = await this.browser.load(clash.browser.key);
      if (draft?.revision !== clash.browser.revision) throw new DraftConflict();
      const saved = await account.save(contentOf(draft), clash.account.revision);
      await this.browser.remove(draft.key, draft.revision).catch(() => {});
      // The open browser copy now lives on the account; an open account copy was replaced.
      if (this.open?.key === draft.key)
        this.open = this.open.where === 'browser' ? { key: saved.key, where: 'account', revision: saved.revision } : null;
    } else {
      await this.browser.remove(clash.browser.key, clash.browser.revision);
      if (this.open?.where === 'browser' && this.open.key === clash.browser.key) this.open = null;
    }
  }
  /** The copy a clash choice discards, for its download. */
  otherOf(clash: Clash, keep: Where) {
    return keep === 'browser' ? this.need().load(clash.account.key) : this.browser.load(clash.browser.key);
  }

  storeOf(where: Where): DraftStore { return where === 'account' ? this.need() : this.browser; }
  need(): DraftStore {
    if (!this.account) throw new AccountError('offline', 'Sign in to use your Arrow account.');
    return this.account;
  }
  async addHere(data: Content & { account_revision?: string | null }) {
    try { return await this.browser.save(data, null); }
    catch (e) {
      if (e instanceof DraftConflict) throw Error('Check for a draft in another tab. Download your changes before reopening the saved draft.');
      throw Error(BROWSER_FAILED);
    }
  }
  async keepHere(data: Content, accountRevision: string, note: string): Promise<Saved> {
    let saved: Listed;
    try { saved = await this.browser.save({ ...contentOf(data), account_revision: accountRevision }, null); }
    catch (e) {
      throw Error(e instanceof DraftConflict ? "Not saved: your account can't take this draft and this browser already has another draft of " +
        'this section. Download a copy.' : NEITHER);
    }
    return this.opened(saved, note, accountRevision);
  }
  opened(saved: Listed, note: string, accountRevision?: string | null): Saved {
    this.open = { key: saved.key, where: saved.where, revision: saved.revision,
      ...(saved.where === 'browser' && accountRevision !== undefined ? { account_revision: accountRevision } : {}) };
    return { where: saved.where, saved_at: saved.saved_at, note };
  }
}

/** Which draft a page opens by itself: the one this tab had open, else the only one. */
export function draftToReopen(drafts: Listed[], remembered: { where: Where; name: string } | null | undefined): Listed | undefined {
  if (remembered === null) return;
  if (!remembered) return drafts.length === 1 ? drafts[0] : undefined;
  return drafts.find(d => d.name === remembered.name && d.where === remembered.where) ?? drafts.find(d => d.name === remembered.name);
}
const openKey = (project: string) => 'arrow.cad.open.' + project;
/** The draft open in this tab, kept across reloads and the GitHub sign-in (null: none, by choice). */
export function rememberOpen(project: string, open: { where: Where; name: string } | null) {
  try { sessionStorage.setItem(openKey(project), JSON.stringify(open && { where: open.where, name: open.name })); } catch { /* tab only */ }
}
export function rememberedOpen(project: string): { where: Where; name: string } | null | undefined {
  try {
    const value = sessionStorage.getItem(openKey(project));
    if (value === null) return;
    const open = JSON.parse(value);
    if (open === null) return null;
    return (open?.where === 'account' || open?.where === 'browser') && typeof open.name === 'string' ? open : undefined;
  } catch { return; }
}

const noteKey = (project: string, pr: number) => 'arrow.cad.note.' + project + '.' + pr;
export function loadNote(project: string, pr: number) {
  try { return sessionStorage.getItem(noteKey(project, pr)) || ''; } catch { return ''; }
}
export function saveNote(project: string, pr: number, text: string) {
  try { if (text) sessionStorage.setItem(noteKey(project, pr), text); else sessionStorage.removeItem(noteKey(project, pr)); } catch { /* tab only */ }
}
