import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
import {CAD_FOLDERS, GITHUB_PROJECTS, GITHUB_REPOS} from '../lib.mjs';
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

test('the SolidCraft upgrade gate rebuilds the designs in the same repositories and folders',()=>{
  const gate=fileURLToPath(new URL('../check/gate.py',import.meta.url));
  const projects=JSON.parse(execFileSync('python3',['-I',gate,'projects'],{encoding:'utf8'}));
  assert.deepEqual(Object.keys(projects).sort(),[...GITHUB_PROJECTS].sort());
  for (const project of GITHUB_PROJECTS) {
    assert.deepEqual(projects[project],{repository:GITHUB_REPOS.get(project),folders:CAD_FOLDERS.get(project)},project);
  }
});
