// One SolidCraft editor per page, kept running between edits (Shared CAD Phase 1, item 1.6).
//
// The editor is cad-editor/bridge.html on the editor origin with SolidCraft inside it. Loading it
// costs an 89 MB download the first time and a few seconds after that, and opening a Caribou section
// costs tens of seconds of SolidCraft's own work. So this module:
// - starts the editor when someone shows intent (warm), before they click;
// - opens the section they selected in the background (prepare), for Edit to take over;
// - keeps the editor running when they close it, and reuses it for the next edit.
//
// Reuse is safe because a session only ever takes over a design that is exactly what it asked for:
// the same key (what was opened, and from which text), and SolidCraft's own document id and revision
// unchanged since it was opened or saved. Anything else is closed with the bridge's 'reset' (every
// design closed without saving, the bridge's section state cleared, checked to be one blank design),
// or the editor is replaced by a fresh one. An editor bridge without 'reset' (an older deploy) is
// used for one session and then replaced, as before this module.
//
// DOM-free: EditorDock.vue owns the iframe element and passes its messages to receive().
import { reactive } from 'vue';
import { learnBridge } from './linkedChoice.ts';

export type Request = (method: string, args?: unknown, onLoading?: (text: string) => void) => Promise<any>;

// What the editor opens when it loads: SolidCraft's sample plate (the default, so Practice can take
// it over at once), the airframe from its cache, or nothing (for an older bridge).
export type Start = 'sample' | 'plain' | `airframe:${string}`;

export interface Opened { errors?: number; internal?: boolean }

export interface OpenSpec {
  /** What is open when done (sessionKey). Equal keys are interchangeable. */
  key: string;
  /** The editor must have loaded with this: the sample plate, or a cached airframe. */
  start?: Start;
  /** The bridge calls that open it. None: take what the editor loaded with (start). */
  open?: (request: Request) => Promise<Opened | void>;
  /** May be kept open after the session for the next one with the same key. */
  reusable?: boolean;
}

export interface Background { key: string; label: string; since: number; usual?: number; ready: boolean }

// What a session is waiting for: the editor to start, its design to open, or a previous open to finish.
export type Stage = 'starting' | 'opening' | 'finishing';

interface Held { key: string; document_id: string; revision: number; location?: string; opened: Opened }
type Content = 'start' | 'blank' | 'dirty' | Held;

interface Pending { ok: (value: any) => void; fail: (error: Error) => void; onLoading?: (text: string) => void }

export interface EngineOptions {
  origin: string;
  /** app.arrowair.com loads /app-bridge.html; every other host /bridge.html. */
  production?: boolean;
  /** Whether the editor may start ahead of a click (device.ts). */
  mayWarm?: () => boolean;
  now?: () => number;
  /** Called when a new editor loads (tests stand in for the iframe here). */
  onLoad?: (src: string) => void;
}

// How long one bridge request may take before the editor counts as stuck.
function timeoutFor(method: string): number {
  if (['assembly', 'viewAssembly', 'native'].includes(method)) return 360000;
  if (['import', 'resume', 'export', 'downloadAssembly', 'reset'].includes(method)) return 180000;
  return 45000;
}

export function bridgeAddress(origin: string, production: boolean, start: Start): string {
  const page = origin + (production ? '/app-bridge.html' : '/bridge.html');
  if (start === 'sample') return page + '?sample';
  if (start.startsWith('airframe:')) return page + '?airframe=' + start.slice('airframe:'.length);
  return page;
}

// What a session opens, as a key: the kind of session, its name, the revision it starts from and
// the exact text (by SHA-256). Two sessions with the same key open the same design.
export async function sessionKey(kind: 'assembly' | 'import' | 'sample', name: string, sha: string, text: string) {
  if (kind === 'sample') return 'sample';
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  const hex = Array.from(new Uint8Array(digest), b => b.toString(16).padStart(2, '0')).join('');
  return [kind, name, sha, hex].join(':');
}

class Deferred<T = void> {
  promise: Promise<T>;
  resolve!: (value: T) => void;
  reject!: (error: Error) => void;
  constructor() {
    this.promise = new Promise<T>((resolve, reject) => { this.resolve = resolve; this.reject = reject; });
    this.promise.catch(() => {});
  }
}

// A session's use of the editor, from claim() until release().
export class Lease {
  adopted = false;
  opened: Opened = {};
  readonly ready: Promise<void>;
  readonly spec: OpenSpec;
  released = false;
  // The design the session last left in a known state (opened, or saved as a draft).
  mark?: Held;
  private engine: EditorEngine;

  constructor(engine: EditorEngine, spec: OpenSpec, run: (lease: Lease) => Promise<void>) {
    this.engine = engine;
    this.spec = spec;
    this.ready = run(this);
    this.ready.catch(() => {});
  }

  request: Request = (method, args, onLoading) => {
    if (this.released) return Promise.reject(Error('Editor closed'));
    return this.engine.request(method, args, onLoading);
  };

  // After Review draft: SolidCraft holds exactly the saved text, at this document and revision.
  saved(key: string, at: { document_id: string; revision: number; location?: string }) {
    if (this.spec.reusable) this.mark = { key, document_id: at.document_id, revision: at.revision, location: at.location, opened: {} };
  }

  release() {
    if (this.released) return;
    this.released = true;
    this.engine.release(this);
  }
}

export class EditorEngine {
  readonly origin: string;
  readonly production: boolean;
  // For the page and the editor dialog. Changing frameKey or src loads a new editor.
  readonly state = reactive({
    src: '',
    frameKey: 0,
    phase: 'off' as 'off' | 'loading' | 'ready' | 'failed',
    loaded: 0,
    total: 0,
    loadingSince: 0,
    error: '',
    // The section opening in the background, for the page's next-step line.
    background: null as Background | null,
    // While a session is shown but not ready or busy, SolidCraft takes no input.
    frameInert: true,
    // Whether this editor has run for this page before (its engine is then in the browser's cache).
    loadedBefore: false,
  });
  private mayWarm: () => boolean;
  private now: () => number;
  private onLoad?: (src: string) => void;
  private port?: MessagePort;
  private pending = new Map<number, Pending>();
  private nextId = 0;
  private connected = new Deferred();
  private operations: string[] = [];
  private startedWith: Start = 'sample';
  private content: Content = 'dirty';
  private opening?: { key: string; since: number; promise: Promise<void>; frame: number };
  private lease?: Lease;
  private queued?: OpenSpec & { label: string; usual?: number };
  private pumping = false;
  private settling: Promise<void> = Promise.resolve();
  private sampleText?: string;
  private disposed = false;

  constructor(options: EngineOptions) {
    this.origin = options.origin;
    this.production = !!options.production;
    this.mayWarm = options.mayWarm ?? (() => false);
    this.now = options.now ?? (() => Date.now());
    this.onLoad = options.onLoad;
  }

  get canReset() {
    return this.operations.includes('reset');
  }

  // Whether the connected bridge has an operation added after arrow.cad.v1 (its 'capabilities').
  supports(operation: string) {
    return this.operations.includes(operation);
  }

  // When the open in flight started, for the session's progress text (background opens count).
  openingSince(key: string): number | undefined {
    return this.opening?.key === key ? this.opening.since : undefined;
  }

  // ---- The editor's iframe ----

  private start(start: Start) {
    this.disconnect('A new editor replaced this one.');
    this.startedWith = start;
    // A plain editor starts with SolidCraft's own blank design.
    this.content = start === 'plain' ? 'blank' : 'start';
    this.operations = [];
    this.opening = undefined;
    this.connected = new Deferred();
    Object.assign(this.state, {
      src: bridgeAddress(this.origin, this.production, start), frameKey: this.state.frameKey + 1,
      phase: 'loading', loaded: 0, total: 0, loadingSince: this.now(), error: '',
    });
    this.onLoad?.(this.state.src);
  }

  private disconnect(reason: string) {
    this.port?.close();
    this.port = undefined;
    for (const receipt of this.pending.values()) receipt.fail(Error(reason));
    this.pending.clear();
  }

  // A message from the current iframe (EditorDock checks its source and origin).
  receive(data: unknown, ports: readonly MessagePort[] = []) {
    const message = data as { type?: string; loaded?: unknown; total?: unknown; error?: unknown } | string;
    if (message === 'arrow.cad.v1') {
      if (ports[0] && !this.port) void this.attach(ports[0]);
      return;
    }
    if (typeof message !== 'object' || !message) return;
    if (message.type === 'cad-loading' && Number.isSafeInteger(message.loaded) && Number.isSafeInteger(message.total)) {
      this.state.loaded = Math.max(0, message.loaded as number);
      this.state.total = Math.max(0, message.total as number);
    } else if (message.type === 'cad-startup-error') {
      this.fail(String(message.error).slice(0, 300));
    }
  }

  private fail(error: string) {
    this.state.phase = 'failed';
    this.state.error = error;
    this.disconnect(error);
    this.connected.reject(Error(error));
  }

  private async attach(port: MessagePort) {
    const frame = this.state.frameKey;
    this.port = port;
    port.onmessage = ({ data }) => {
      const receipt = this.pending.get(data?.id);
      if (!receipt) return;
      if (data.loading) return receipt.onLoading?.(String(data.loading));
      this.pending.delete(data.id);
      if (data.error) receipt.fail(Error(data.error));
      else receipt.ok(data.result);
    };
    try {
      this.operations = (await this.request('capabilities'))?.operations ?? [];
    } catch {
      this.operations = [];   // an older bridge: 'Unknown CAD operation.'
    }
    if (frame !== this.state.frameKey) return;
    // The model card offers Make this one independent once it knows this editor can.
    learnBridge(this.origin, this.operations);
    this.state.phase = 'ready';
    this.state.loadedBefore = true;
    this.connected.resolve();
    // The sample plate as this SolidCraft exports it, to open it again later without a reload.
    if (this.startedWith === 'sample' && this.sampleText === undefined && this.canReset) {
      try {
        const sample = await this.request('export');
        if (frame === this.state.frameKey && typeof sample?.text === 'string') this.sampleText = sample.text;
      } catch { /* Practice then loads a fresh editor. */ }
    }
  }

  request: Request = (method, args = {}, onLoading) => new Promise((resolve, reject) => {
    const port = this.port;
    if (!port) return reject(Error('Editor not connected.'));
    const id = ++this.nextId;
    const timer = setTimeout(() => {
      this.pending.delete(id);
      reject(Error('SolidCraft is still busy. Check the model before trying again.'));
    }, timeoutFor(method));
    this.pending.set(id, {
      ok: value => { clearTimeout(timer); resolve(value); },
      fail: error => { clearTimeout(timer); reject(error); },
      onLoading,
    });
    port.postMessage({ id, method, args });
  });

  // ---- Before a click ----

  // Someone may edit soon: load the editor now, hidden. With the sample plate when they are about to
  // practice, else with SolidCraft's blank design.
  warm(start: 'sample' | 'plain' = 'plain') {
    if (!this.disposed && !this.state.src && this.mayWarm()) this.start(start);
  }

  // Someone selected a section: open it in the background, for Edit to take over. Only with a
  // bridge that can reset (a background open must be undoable) and when no session is open. The
  // latest selection wins; an open already running finishes first (SolidCraft can't be interrupted).
  prepare(spec: OpenSpec & { label: string; usual?: number }) {
    if (this.disposed || !this.mayWarm()) return;
    this.warm('plain');
    this.queued = spec;
    void this.pump();
  }

  // The person went another way (downloaded the section, opened a draft or a review): no background
  // open after this. One already running finishes: SolidCraft can't be interrupted, and a new editor
  // iframe would only wait for it in the same process. It stays ready for Edit to take over.
  stopBackground() {
    this.queued = undefined;
  }

  private async pump() {
    if (this.pumping) return;
    this.pumping = true;
    try {
      while (this.queued && !this.lease) {
        await this.connected.promise.catch(() => {});
        await this.settling;
        const spec = this.queued;
        if (!spec || this.lease || this.state.phase !== 'ready' || !this.canReset) break;
        if (this.holds(spec.key) || this.opening?.key === spec.key) {
          this.queued = undefined;
          continue;
        }
        if (this.opening) {
          await this.opening.promise.catch(() => {});
          continue;
        }
        this.queued = undefined;
        const frame = this.state.frameKey;
        try {
          await this.clear();
          if (this.lease || this.queued || frame !== this.state.frameKey) continue;
          const background: Background = { key: spec.key, label: spec.label, since: this.now(), usual: spec.usual, ready: false };
          this.state.background = background;
          await this.run(spec);
          if (this.state.background?.key === spec.key) this.state.background = { ...background, ready: true };
        } catch {
          if (this.state.background?.key === spec.key) this.state.background = null;
        }
      }
    } finally {
      this.pumping = false;
    }
  }

  // ---- Sessions ----

  // The editor dialog's session takes the editor now. lease.ready settles when the design is open,
  // taken over from what was already open, or not openable.
  claim(spec: OpenSpec, onStage?: (stage: Stage, since: number) => void): Lease {
    this.lease?.release();
    this.queued = undefined;
    const lease = new Lease(this, spec, async lease => {
      try { await this.serve(lease, onStage); }
      finally { if (this.state.background) this.state.background = null; }
    });
    this.lease = lease;
    return lease;
  }

  private async serve(lease: Lease, onStage?: (stage: Stage, since: number) => void) {
    const { spec } = lease;
    const wanted: Start = spec.start ?? 'sample';
    const current = () => this.lease === lease && !lease.released;
    await this.settling;
    if (!current()) throw Error('Editor closed');
    // A fresh editor loads with what this session needs: the sample plate or an airframe, else nothing.
    const fresh = () => this.start(spec.start ?? 'plain');
    const needsLoad = wanted.startsWith('airframe:') && !(this.startedWith === wanted && this.content === 'start');
    if (!this.state.src || this.state.phase === 'failed' || needsLoad) fresh();
    if (this.state.phase === 'loading') onStage?.('starting', this.state.loadingSince);
    await this.connected.promise;
    if (!current()) throw Error('Editor closed');

    // An open in flight: take it over if it is this design. Otherwise wait for it to finish: SolidCraft
    // can't be interrupted, and a new editor iframe would wait for it in the same process anyway.
    if (this.opening) {
      onStage?.(this.opening.key === spec.key ? 'opening' : 'finishing', this.opening.since);
      await this.opening.promise.catch(() => {});
      if (!current()) throw Error('Editor closed');
    }
    if (await this.adopt(lease)) return;
    if (!current()) throw Error('Editor closed');

    // What the editor loaded with: the sample plate for Practice, or a cached airframe.
    if (spec.start && this.content === 'start' && this.startedWith === spec.start) {
      if (!spec.open) {
        lease.adopted = true;
        return this.remember(lease, {});
      }
      onStage?.('opening', this.now());
      return this.open(lease);
    }

    // Everything else starts from a blank design, or the sample plate opened again.
    if (spec.start === 'sample' && !(this.canReset && this.sampleText !== undefined)) {
      fresh();
      onStage?.('starting', this.state.loadingSince);
      await this.connected.promise;
      if (!current()) throw Error('Editor closed');
      lease.adopted = true;
      return this.remember(lease, {});
    }
    if (this.content !== 'blank') {
      if (!this.canReset) {
        fresh();
        onStage?.('starting', this.state.loadingSince);
        await this.connected.promise;
      } else {
        try { await this.clear(); }
        catch {
          fresh();
          onStage?.('starting', this.state.loadingSince);
          await this.connected.promise;
        }
      }
      if (!current()) throw Error('Editor closed');
    }
    onStage?.('opening', this.now());
    if (spec.start === 'sample') {
      // The sample plate, as this SolidCraft exported it on a fresh start.
      const sample = this.sampleText!;
      return this.open(lease, async request => { await request('import', { text: sample, name: 'Sample Plate' }); });
    }
    return this.open(lease);
  }

  private async open(lease: Lease, open = lease.spec.open) {
    const opened = await this.run({ ...lease.spec, open });
    lease.opened = opened;
    if (this.content !== 'dirty' && typeof this.content === 'object') lease.mark = { ...this.content };
  }

  // Runs one open, tracked so a session can take over a background open of the same design.
  private run(spec: OpenSpec): Promise<Opened> {
    const frame = this.state.frameKey;
    this.content = 'dirty';
    let opened: Opened = {};
    const promise = (async () => {
      opened = (await spec.open?.(this.request)) || {};
      const now = await this.request('revision');
      if (frame === this.state.frameKey)
        this.content = { key: spec.key, document_id: now.document_id, revision: now.revision, location: now.location, opened };
    })();
    const entry = { key: spec.key, since: this.now(), promise, frame };
    this.opening = entry;
    void promise.finally(() => { if (this.opening === entry) this.opening = undefined; }).catch(() => {});
    return promise.then(() => opened);
  }

  private holds(key: string) {
    return typeof this.content === 'object' && this.content.key === key;
  }

  // Take over the design already open if it is exactly this one, unchanged.
  private async adopt(lease: Lease) {
    const held = this.content;
    if (typeof held !== 'object' || held.key !== lease.spec.key) return false;
    try {
      const now = await this.request('revision');
      if (now.document_id !== held.document_id || now.revision !== held.revision || now.location !== held.location) {
        this.content = 'dirty';
        return false;
      }
    } catch {
      this.content = 'dirty';
      return false;
    }
    lease.adopted = true;
    lease.opened = held.opened;
    lease.mark = { ...held };
    return true;
  }

  private async remember(lease: Lease, opened: Opened) {
    const now = await this.request('revision');
    this.content = { key: lease.spec.key, document_id: now.document_id, revision: now.revision, location: now.location, opened };
    lease.opened = opened;
    lease.mark = { ...this.content };
  }

  // Back to one blank design (bridge 'reset').
  private async clear() {
    if (this.content === 'blank') return;
    if (!this.canReset) throw Error('This editor can’t start over.');
    this.content = 'dirty';
    await this.request('reset');
    this.content = 'blank';
    if (this.state.background) this.state.background = null;
  }

  // The session is over (closed, saved or gone). Keep its design if SolidCraft still has exactly
  // what the session last marked and the session allows it; otherwise close everything now.
  release(lease: Lease) {
    if (this.lease !== lease) return;
    this.lease = undefined;
    this.state.frameInert = true;
    // Closed before SolidCraft started (slow, or stuck): stop it, as closing always did. The next
    // session starts a fresh editor; finished downloads come from the browser's cache.
    if (this.state.phase === 'loading') {
      this.disconnect('Editor closed');
      this.connected.reject(Error('Editor closed'));
      Object.assign(this.state, { src: '', phase: 'off', loaded: 0, total: 0 });
      this.content = 'dirty';
      return;
    }
    const frame = this.state.frameKey;
    const mark = lease.spec.reusable ? lease.mark : undefined;
    // An open still running finishes on its own; run() records what it opened.
    if (this.opening && this.opening.frame === frame) {
      void this.pump();
      return;
    }
    this.content = 'dirty';
    this.settling = (async () => {
      if (!this.canReset || this.state.phase !== 'ready') return;
      await this.idle();
      if (frame !== this.state.frameKey || this.lease) return;
      try {
        const now = mark && await this.request('revision');
        if (mark && now.document_id === mark.document_id && now.revision === mark.revision && now.location === mark.location) {
          this.content = mark;
          return;
        }
        if (frame === this.state.frameKey && !this.lease) await this.clear();
      } catch { /* The next session starts a fresh editor. */ }
    })();
    void this.settling.then(() => this.pump());
  }

  // Until the requests a closed session left running have answered (at most a minute).
  private async idle() {
    for (const until = this.now() + 60000; this.pending.size && this.now() < until;)
      await new Promise(resolve => setTimeout(resolve, 100));
  }

  dispose() {
    this.disposed = true;
    this.queued = undefined;
    this.lease = undefined;
    this.disconnect('Editor closed');
    Object.assign(this.state, { src: '', phase: 'off', background: null });
  }
}
