// Deliberately failing test: proves a red check blocks merging to main. Never merge this.
import assert from 'node:assert/strict';
import { test } from 'node:test';
test('this failure must block the merge', () => { assert.equal(1, 2); });
