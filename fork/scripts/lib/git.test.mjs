import assert from 'node:assert/strict';
import {resolve} from 'node:path';
import {test} from 'node:test';
import {git, splitNul} from './git.mjs';
import {repoRoot} from './paths.mjs';

test('splitNul drops empty entries', () => {
  assert.deepEqual(splitNul('a\0b c\0\0'), ['a', 'b c']);
  assert.deepEqual(splitNul(''), []);
});

test('git runs in the repository root', () => {
  assert.equal(resolve(git(['rev-parse', '--show-toplevel']).trim()), repoRoot);
});

test('git throws with stderr, or returns null when allowed to fail', () => {
  assert.throws(() => git(['rev-parse', '--verify', 'refs/heads/no-such-branch']), /git rev-parse --verify .* failed/);
  assert.equal(git(['rev-parse', '--verify', 'refs/heads/no-such-branch'], {allowFailure: true}), null);
});
