import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

const bridge = readFileSync(new URL('../../../cad-editor/bridge.html', import.meta.url), 'utf8');
const native = bridge.slice(bridge.indexOf("case 'native': {"), bridge.indexOf("case 'viewAssembly':"));
const ready = bridge.slice(bridge.indexOf('async function waitForAircraft('), bridge.indexOf('// The complete aircraft ('));

async function open(change) {
  const names = ['01_Frame', '06_Mounts_and_guides', '07_Landing_gear'];
  let revision = 7, document_id = 'caribou', dirty = false;
  const editor = {
    async execute(command) {
      if (command === 'document.list') return {documents: [{active: true, name: 'Aircraft', document_id}]};
      if (command === 'view.fit' && change === 'fit') revision++;
    },
    async inspect() { return {bodies: ['body'], timeline: names.map(name => ({name})), dirty}; },
    async request(command) {
      if (command === 'document.revision') return {document_id, revision};
      assert.equal(command, 'ui.operations');
      if (change === 'import') revision++;
      return {operations: [], finished: []};
    },
  };
  const frame = {contentWindow: {}, set src(url) { this.contentWindow = {solidcraft: editor}; }};
  const run = runInNewContext(ready + `
    (async args => {
      let app = {}, result, context;
      switch ('native') { ${native} }
      return result;
    })`, {
    Blob, frame, window: {}, clearTimeout, setTimeout: (fn, ms) => setTimeout(fn, ms === 350 ? 0 : ms),
    aircraftViews: new Map([[1, {sections: {frame: 1, mounts: 2, gear: 3}}]]),
    projectionOff: async app => {
      assert.equal(app, editor);
      revision++; // 0.78.0 can issue a new clean revision during editor setup.
      if (change === 'dirty') dirty = true;
      if (change === 'swap') document_id = 'other';
    },
  });
  return run({section: 'aircraft', file: new Blob([new Uint8Array(100)])});
}

test('native aircraft guards the configured session and returns its revision', async () => {
  const result = await open();
  assert.equal(result.revision, 8);
  assert.equal(result.document_id, 'caribou');
  for (const change of ['fit', 'import', 'dirty', 'swap']) await assert.rejects(open(change), /aircraft changed/i);
});
