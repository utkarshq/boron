import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {mkdtempSync, realpathSync, rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join, resolve} from 'node:path';
import {test} from 'node:test';
import {git, splitNul} from './git.mjs';
import {repoRoot} from './paths.mjs';

test('git returns null with allowFailure only when git exited with an error', () => {
  assert.equal(git(['rev-parse', '--verify', 'refs/heads/no-such-branch'], {allowFailure: true}), null);
  const missing = join(tmpdir(), 'phoneagent-missing-cwd-' + process.pid, 'missing');
  assert.throws(() => git(['status'], {cwd: missing, allowFailure: true}), /^Error: git status failed: /);
});

test("git runs in the given cwd and puts git's stderr in the error", () => {
  const cwd = mkdtempSync(join(tmpdir(), 'phoneagent-git-'));
  const gitVariables = Object.entries(process.env).filter(([name]) => name.toUpperCase().startsWith('GIT_'));
  for (const [name] of gitVariables) delete process.env[name];
  try {
    const status = spawnSync('git', ['status'], {cwd, encoding: 'utf8'});
    assert.notEqual(status.status, 0);
    assert.throws(() => git(['status'], {cwd}), error => {
      assert.equal(error.message, `git status failed: ${status.stderr.trim()}`);
      assert.doesNotMatch(error.message, /Command failed/);
      return true;
    });
    assert.equal(git(['status'], {cwd, allowFailure: true}), null);
    git(['init', '-q'], {cwd});
    assert.equal(realpathSync.native(git(['rev-parse', '--show-toplevel'], {cwd}).trim()), realpathSync.native(cwd));
  } finally {
    for (const [name, value] of gitVariables) process.env[name] = value;
    rmSync(cwd, {recursive: true, force: true});
  }
});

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
