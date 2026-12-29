import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {test} from 'node:test';
import {repoRoot} from './lib/paths.mjs';

const run = (...args) => spawnSync(process.execPath, ['fork/scripts/check-release.mjs', ...args], {
  cwd: repoRoot, encoding: 'utf8', env: {...process.env, GH_TOKEN: 'dummy'},
});
const zero = '0'.repeat(40);
test('check-release exits 2 for a missing tag, an unknown flag, constructor, and a repeated flag', () => {
  for (const args of [[], ['--tag', 'v1', 'constructor'], ['--tag', 'v1', '--wat'], ['--tag', 'v1', '--tag', 'v2']]) {
    const result = run(...args, '--commit', zero);
    assert.equal(result.status, 2, result.stderr);
  }
  assert.match(run('--tag', 'v1', 'constructor', '--commit', zero).stderr, /unknown or incomplete argument: constructor/);
  const constructor = run('--tag', 'v1', '--commit', zero, 'constructor', 'x');
  assert.equal(constructor.status, 2);
  assert.match(constructor.stderr, /unknown or incomplete argument: constructor/);
  assert.match(run('--tag', 'v1', '--tag', 'v2', '--commit', zero).stderr, /--tag was given more than once/);
  assert.equal(run('--tag', 'v1', '--commit', zero, '--notes-out', '').status, 2);
  assert.equal(run('--tag', 'v1', '--commit', zero, '--cert-sha256', 'ab'.repeat(32)).status, 1);
});
test('check-release exits 2 for an app ref or a commit that is not a full name', () => {
  for (const [args, message] of [
    [['--commit', zero, '--app-ref', 'origin/app'], '--app-ref must be a full ref name that starts with refs/'],
    [['--commit', 'not-a-ref'], '--commit must be HEAD, a full ref name that starts with refs/, or a 40-character commit ID'],
    [['--commit', 'A'.repeat(40)], '--commit must be HEAD, a full ref name that starts with refs/, or a 40-character commit ID'],
  ]) {
    const result = run('--tag', 'v1', ...args);
    assert.equal(result.status, 2, result.stderr);
    assert.ok(result.stderr.includes(message), result.stderr);
  }
});
test('check-release prints one error line and no stack trace when the commit does not exist', () => {
  const result = run('--tag', 'v1', '--commit', zero);
  assert.equal(result.status, 1);
  assert.equal((result.stderr.match(/::error::/g) || []).length, 1, result.stderr);
  assert.doesNotMatch(result.stderr, /\n\s+at /);
});
