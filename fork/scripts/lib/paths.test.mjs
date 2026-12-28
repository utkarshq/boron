import assert from 'node:assert/strict';
import {existsSync} from 'node:fs';
import {basename, join} from 'node:path';
import {test} from 'node:test';
import {forkDir, repoRoot} from './paths.mjs';

test('forkDir is the fork directory inside repoRoot', () => {
  assert.equal(basename(forkDir), 'fork');
  assert.equal(join(repoRoot, 'fork'), forkDir);
  assert.ok(existsSync(join(repoRoot, 'package.json')));
});
