import test from 'node:test';
import assert from 'node:assert/strict';
import {CAD_FOLDERS, GITHUB_PROJECTS} from '../lib.mjs';
import {cadFile, cadFolder} from '../../../src/modules/cad/repository.ts';

test('the browser and the gateway put each project\'s designs in the same folder',()=>{
  for (const project of GITHUB_PROJECTS) {
    assert.equal(cadFolder(project), CAD_FOLDERS.get(project)[0], project);
    assert.equal(cadFile(project, 'frame'), CAD_FOLDERS.get(project)[0] + 'frame.json', project);
  }
  assert.equal(cadFolder('caribou'), 'pt1.5/cad/solidcraft/');
  assert.deepEqual(CAD_FOLDERS.get('caribou'), ['pt1.5/cad/solidcraft/', 'cad/solidcraft/']);
  assert.equal(cadFolder('quiver'), 'cad/solidcraft/');
});
