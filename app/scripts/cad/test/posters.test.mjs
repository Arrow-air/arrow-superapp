import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { posterFor, posters } from '../../../src/modules/cad/posters.ts';
import { pins } from '../../../src/modules/cad/QuickMesh.ts';

const sha256 = data => createHash('sha256').update(data).digest('hex');

test('every poster is a small WebP made from published display revisions', () => {
  assert.ok(posters.length > 0);
  const published = new Set(pins.map(pin => pin.name + ':' + pin.src));
  for (const poster of posters) {
    const bytes = readFileSync(new URL(poster.url));
    assert.equal(sha256(bytes), poster.digest, poster.url + ' changed without a new digest');
    assert.ok(bytes.length < 80_000, poster.url + ' is over 80 KB');
    assert.equal(bytes.subarray(0, 4).toString('latin1'), 'RIFF');
    assert.equal(bytes.subarray(8, 12).toString('latin1'), 'WEBP');
    for (const [name, src] of Object.entries(poster.sources))
      assert.ok(published.has(name + ':' + src), name + ' in ' + poster.url + ' is not a published display revision');
  }
});

test('a poster needs exactly its sections and source texts', async () => {
  const list = [
    { sources: { frame: sha256('F'), 'mounts-and-guides': sha256('M') }, bodies: 2, url: 'two', digest: '' },
    { sources: { frame: sha256('F'), 'mounts-and-guides': sha256('M'), 'landing-gear': sha256('G') },
      bodies: 3, url: 'three', digest: '' },
  ];
  const frame = { key: 'frame', text: 'F' }, mounts = { key: 'mounts-and-guides', text: 'M' };
  const gear = { key: 'landing-gear', text: 'G' };
  assert.equal(await posterFor([frame, mounts], list), 'two');
  assert.equal(await posterFor([mounts, frame], list), 'two');
  assert.equal(await posterFor([frame, mounts, gear], list), 'three');
  // A missing, extra or changed section never borrows another revision's picture.
  assert.equal(await posterFor([frame], list), '');
  assert.equal(await posterFor([], list), '');
  assert.equal(await posterFor([frame, { ...mounts, text: 'M ' }], list), '');
  assert.equal(await posterFor([frame, mounts, { ...gear, text: 'G2' }], list), '');
  assert.equal(await posterFor([frame, mounts, { key: 'wing', text: 'W' }], list), '');
});
