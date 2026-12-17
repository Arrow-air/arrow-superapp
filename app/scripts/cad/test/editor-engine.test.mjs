// The editor kept running between edits (editorEngine.ts): what a session may take over, when the
// bridge's reset runs, and when a fresh editor loads instead. A fake bridge stands in for
// cad-editor/bridge.html and SolidCraft, with the behaviour measured on the real one (Dec 16):
// '?sample' opens the sample plate, reset leaves one blank design, an edit moves the revision.
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { EditorEngine, sessionKey } from '../../../src/modules/cad/editorEngine.ts';

const tick = () => new Promise(resolve => setTimeout(resolve, 0));
// Open message ports keep node running: close every engine and fake bridge after each test.
const opened = [];
afterEach(() => {
  for (const item of opened.splice(0)) item.close();
});
async function until(ok, what) {
  for (let i = 0; i < 400 && !ok(); i++) await new Promise(resolve => setTimeout(resolve, 2));
  assert(ok(), what);
}

class FakeBridge {
  constructor(src, { reset = true, delays = {} } = {}) {
    this.src = src;
    this.calls = [];
    this.withReset = reset;
    this.delays = delays;
    this.revision = 1;
    this.nextDoc = 1;
    this.context = undefined;
    this.doc = src.includes('?sample') ? { id: 'doc' + this.nextDoc++, text: 'SAMPLE' } : { id: 'doc' + this.nextDoc++, text: '' };
    const channel = new MessageChannel();
    this.port = channel.port1;
    opened.push({ close: () => { channel.port1.close(); channel.port2.close(); } });
    this.port.onmessage = ({ data }) => void this.handle(data);
    this.hostPort = channel.port2;
  }
  edit() { this.revision++; }
  async handle({ id, method, args }) {
    this.calls.push(method);
    const answer = result => this.port.postMessage({ id, result });
    const refuse = error => this.port.postMessage({ id, error });
    const wait = this.delays[method];
    if (wait) await wait;
    switch (method) {
      case 'capabilities':
        return answer({ operations: this.withReset ? ['independent', 'undoIndependent', 'reset'] : ['independent', 'undoIndependent'] });
      case 'export':
        return answer({ text: this.doc.text, document_id: this.doc.id, revision: this.revision });
      case 'reset':
        if (!this.withReset) return refuse('Unknown CAD operation.');
        this.context = undefined;
        this.doc = { id: 'doc' + this.nextDoc++, text: '' };
        this.revision++;
        return answer({ document_id: this.doc.id, revision: this.revision });
      case 'assembly':
        if (this.context) return refuse('Choose a public section.');
        this.context = args.section;
        this.doc = { id: 'doc' + this.nextDoc++, text: args.text };
        this.revision++;
        return answer({ location: 'section', document_id: this.doc.id, revision: this.revision });
      case 'import':
        if (this.context) return refuse('Close the assembly before opening a different document.');
        this.doc = { id: 'doc' + this.nextDoc++, text: args.text };
        this.revision++;
        return answer({ errors: 0 });
      case 'revision':
        return answer({ document_id: this.doc.id, revision: this.revision, ...(this.context ? { location: 'section' } : {}) });
      default:
        return refuse('Unknown CAD operation.');
    }
  }
}

// An engine whose iframe is a FakeBridge, connected a moment after each load.
function setup({ reset = true, warm = true } = {}) {
  const bridges = [];
  let options = { reset };
  const engine = new EditorEngine({
    origin: 'https://cad-editor.arrowair.com', production: true, mayWarm: () => warm, now: () => Date.now(),
    onLoad: src => {
      const bridge = new FakeBridge(src, options);
      bridges.push(bridge);
      setTimeout(() => engine.receive('arrow.cad.v1', [bridge.hostPort]), 1);
    },
  });
  opened.push({ close: () => engine.dispose() });
  return { engine, bridges, set: next => { options = { ...options, ...next }; }, last: () => bridges.at(-1) };
}
const frameText = 'FRAME at main';
const section = async (text = frameText) => ({
  key: await sessionKey('assembly', 'frame', 'a'.repeat(40), text),
  reusable: true,
  open: async request => { await request('assembly', { section: 'frame', text, peer: 'MOUNTS' }); },
});
const practice = { key: 'sample', start: 'sample', reusable: true };

test('the warm editor opens the sample plate, and Practice takes it over without loading again', async () => {
  const { engine, bridges } = setup();
  engine.warm('sample');
  assert.equal(engine.state.src, 'https://cad-editor.arrowair.com/app-bridge.html?sample');
  const lease = engine.claim(practice);
  await lease.ready;
  assert.equal(lease.adopted, true);
  assert.equal(bridges.length, 1);
  assert.deepEqual(bridges[0].calls.filter(c => c !== 'revision' && c !== 'export'), ['capabilities']);
  // The sample plate as SolidCraft exports it, kept to open it again later without a reload.
  await until(() => bridges[0].calls.includes('export'), 'sample exported');
});

test('a section opened in the background is taken over by Edit, timed from when it started', async () => {
  const { engine, bridges } = setup();
  const spec = await section();
  engine.prepare({ ...spec, label: 'Frame', usual: 40 });
  await until(() => engine.state.phase === 'ready', 'connected');
  const bridge = bridges[0];
  await until(() => bridge.calls.includes('assembly'), 'background open started');
  assert.equal(engine.state.background?.label, 'Frame');
  const since = engine.openingSince(spec.key) ?? engine.state.background?.since;
  assert.ok(since > 0);
  const lease = engine.claim(spec);
  await lease.ready;
  assert.equal(lease.adopted, true, 'the background open was taken over');
  assert.equal(bridge.calls.filter(c => c === 'assembly').length, 1, 'opened once');
  assert.equal(bridge.calls.filter(c => c === 'reset').length, 0, 'a plain editor starts blank');
  assert.equal(bridges.length, 1);
  assert.equal(engine.state.background, null);
});

test('Edit for another design while a background open runs waits for it, says so, then starts over', async () => {
  const { engine, bridges, set } = setup();
  let release;
  set({ delays: { assembly: new Promise(resolve => { release = resolve; }) } });
  engine.prepare({ ...(await section()), label: 'Frame' });
  await until(() => bridges[0]?.calls.includes('assembly'), 'background open started');
  const stages = [];
  const lease = engine.claim(await section('MOUNTS text'), stage => stages.push(stage));
  await tick();
  assert.deepEqual(stages, ['finishing'], 'SolidCraft cannot be interrupted: the session waits, and says why');
  bridges[0].delays = {};
  release();
  await lease.ready;
  assert.equal(lease.adopted, false);
  assert.equal(bridges.length, 1, 'no second editor: it would wait in the same process anyway');
  assert.equal(bridges[0].calls.filter(c => c === 'reset').length, 1);
  assert.equal(bridges[0].calls.filter(c => c === 'assembly').length, 2);
});

test('after Review draft, Keep editing takes over the same design; after another change it starts over', async () => {
  const { engine, bridges } = setup();
  engine.warm();
  assert.equal(engine.state.src, 'https://cad-editor.arrowair.com/app-bridge.html', 'warming for an edit loads nothing extra');
  const first = engine.claim(await section());
  await first.ready;
  const bridge = bridges[0];
  // The session edits and saves: SolidCraft now holds exactly the draft text.
  bridge.edit();
  const draftText = 'FRAME with a fillet';
  bridge.doc.text = draftText;
  const at = await first.request('revision');
  first.saved(await sessionKey('assembly', 'frame', 'a'.repeat(40), draftText), at);
  first.release();
  const again = engine.claim(await section(draftText));
  await again.ready;
  assert.equal(again.adopted, true, 'Keep editing takes over the saved design');
  assert.equal(bridge.calls.filter(c => c === 'assembly').length, 1);
  // A change nobody saved: the next session gets a reset and opens again.
  bridge.edit();
  again.release();
  await until(() => bridge.calls.filter(c => c === 'reset').length === 1, 'reset after an unsaved change');
  const third = engine.claim(await section(draftText));
  await third.ready;
  assert.equal(third.adopted, false);
  assert.equal(bridge.calls.filter(c => c === 'assembly').length, 2);
  assert.equal(bridges.length, 1, 'the same editor throughout');
});

test('a design changed after it was marked is never taken over', async () => {
  const { engine, bridges } = setup();
  const lease = engine.claim(await section());
  await lease.ready;
  lease.release();
  await tick();
  // Something moved the revision before the next session (the check runs at claim time).
  bridges[0].edit();
  const next = engine.claim(await section());
  await next.ready;
  assert.equal(next.adopted, false);
  assert.ok(bridges[0].calls.filter(c => c === 'assembly').length === 2 || bridges.length === 2);
});

test('Practice after other edits opens the exported sample plate again, without a reload', async () => {
  const { engine, bridges } = setup();
  engine.warm('sample');
  await until(() => engine.state.phase === 'ready', 'connected');
  await until(() => bridges[0].calls.includes('export'), 'sample kept');
  const edit = engine.claim(await section());
  await edit.ready;
  edit.release();
  const lease = engine.claim(practice);
  await lease.ready;
  assert.equal(bridges.length, 1);
  assert.equal(bridges[0].doc.text, 'SAMPLE');
  assert.ok(bridges[0].calls.includes('import'));
});

test('an editor without reset serves one session, then a fresh one loads; Practice still takes the sample', async () => {
  const { engine, bridges } = setup({ reset: false });
  engine.warm('sample');
  const lease = engine.claim(practice);
  await lease.ready;
  assert.equal(lease.adopted, true);
  lease.release();
  const edit = engine.claim(await section());
  await edit.ready;
  assert.equal(bridges.length, 2);
  assert.equal(bridges[1].src, 'https://cad-editor.arrowair.com/app-bridge.html', 'loads only what the session needs');
  assert.ok(!bridges[0].calls.includes('reset'));
  edit.release();
  const again = engine.claim(await section());
  await again.ready;
  assert.equal(bridges.length, 3, 'never reused without reset');
  // No background opens: they could not be undone.
  engine.prepare({ ...(await section()), label: 'Frame' });
  await tick();
  assert.equal(bridges.length, 3);
});

test('a closed session can no longer reach the editor', async () => {
  const { engine } = setup();
  const lease = engine.claim(await section());
  await lease.ready;
  lease.release();
  await assert.rejects(lease.request('revision'), /Editor closed/);
});

test('no warming or background opens where the editor may not start ahead of a click', async () => {
  const { engine, bridges } = setup({ warm: false });
  engine.warm();
  engine.prepare({ ...(await section()), label: 'Frame' });
  await tick();
  assert.equal(bridges.length, 0);
  assert.equal(engine.state.src, '');
  // A click still opens the editor.
  const lease = engine.claim(await section());
  await lease.ready;
  assert.equal(bridges.length, 1);
});

test('a reset that fails loads a fresh editor', async () => {
  const { engine, bridges } = setup();
  const lease = engine.claim(await section());
  await lease.ready;
  bridges[0].edit();
  bridges[0].handle = (original => async message => {
    if (message.method === 'reset') return bridges[0].port.postMessage({ id: message.id, error: 'SolidCraft kept a design open.' });
    return original.call(bridges[0], message);
  })(bridges[0].handle);
  lease.release();
  const next = engine.claim(await section('MOUNTS text'));
  await next.ready;
  assert.equal(bridges.length, 2);
});

test('startup errors and download progress from the bridge', async () => {
  const engine = new EditorEngine({ origin: 'https://cad-editor.arrowair.com', mayWarm: () => true, onLoad: () => {} });
  engine.warm();
  engine.receive({ type: 'cad-loading', loaded: 1000, total: 89000000 });
  assert.equal(engine.state.loaded, 1000);
  engine.receive({ type: 'cad-loading', loaded: 'x', total: 2 });
  assert.equal(engine.state.total, 89000000);
  const lease = engine.claim(practice);
  await tick();
  engine.receive({ type: 'cad-startup-error', error: 'SolidCraft could not start.' });
  await assert.rejects(lease.ready, /could not start/);
  assert.equal(engine.state.phase, 'failed');
  // The next session tries a fresh editor.
  lease.release();
  const loads = engine.state.frameKey;
  engine.claim(practice);
  await tick();
  assert.equal(engine.state.frameKey, loads + 1);
  engine.dispose();
});

test('closing before SolidCraft started stops that editor; the next session starts a fresh one', async () => {
  const engine = new EditorEngine({ origin: 'https://cad-editor.arrowair.com', mayWarm: () => true, onLoad: () => {} });
  const lease = engine.claim(practice);
  await tick();
  assert.equal(engine.state.phase, 'loading');
  lease.release();
  await assert.rejects(lease.ready, /Editor closed/);
  assert.equal(engine.state.src, '');
  const loads = engine.state.frameKey;
  engine.claim(practice);
  await tick();
  assert.equal(engine.state.frameKey, loads + 1);
  engine.dispose();
});

test('going another way cancels a background open that has not started; one running finishes and stays', async () => {
  const { engine, bridges, set } = setup();
  let release;
  set({ delays: { capabilities: new Promise(resolve => { release = resolve; }) } });
  engine.prepare({ ...(await section()), label: 'Frame' });
  engine.stopBackground();
  release();
  await until(() => engine.state.phase === 'ready', 'connected');
  await tick();
  assert.ok(!bridges[0].calls.includes('assembly'), 'the queued open never ran');
  // Running: it finishes, and Edit takes it over.
  set({ delays: {} });
  engine.prepare({ ...(await section()), label: 'Frame' });
  await until(() => bridges[0].calls.includes('assembly'), 'background open started');
  engine.stopBackground();
  await until(() => engine.state.background?.ready, 'it finished');
  const lease = engine.claim(await section());
  await lease.ready;
  assert.equal(lease.adopted, true);
  assert.equal(bridges.length, 1);
});

test('progress text: the usual time when measured, time so far, and when it takes longer than usual', async () => {
  const { waitText, megabytes } = await import('../../../src/modules/cad/waits.ts');
  assert.equal(waitText(0.4, 40), ' · usually about 40 s');
  assert.equal(waitText(12.9, 40), ' · usually about 40 s · 12 s so far');
  assert.equal(waitText(75, 40), ' · taking longer than usual · 75 s so far');
  assert.equal(waitText(1, undefined), '');
  assert.equal(waitText(5, undefined), ' · 5 s so far');
  assert.equal(megabytes(34.4e6), '34 MB');
});
