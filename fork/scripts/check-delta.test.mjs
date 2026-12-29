import assert from 'node:assert/strict';
import {execFileSync, spawnSync} from 'node:child_process';
import {copyFileSync, mkdirSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join} from 'node:path';
import {test} from 'node:test';
import {repoRoot} from './lib/paths.mjs';

const command = join(repoRoot, 'fork/scripts/check-delta.mjs');

test('check-delta exits 2 for a --base that is not a full ref name or a commit ID', () => {
  for (const base of ['origin/main', 'HEAD', 'a'.repeat(39), 'A'.repeat(40)]) {
    const result = spawnSync(process.execPath, [command, '--base', base], {
      cwd: repoRoot,
      encoding: 'utf8',
      env: {...process.env, PATH: ''},
    });
    assert.equal(result.status, 2, base);
    assert.match(result.stderr, /--base must be a full ref name that starts with refs\/, or a 40-character commit ID/);
  }
});

test('a tag named origin/main does not hide an unlisted upstream change', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'phoneagent-delta-'));
  const runGit = (...args) => execFileSync('git', args, {cwd, stdio: 'pipe', encoding: 'utf8'}).trim();
  const commit = message => runGit('-c', 'user.name=Test', '-c', 'user.email=test@example.com',
    '-c', 'commit.gpgsign=false', 'commit', '-qm', message);
  try {
    runGit('init', '-q');
    for (const file of ['fork/scripts/check-delta.mjs', 'fork/scripts/lib/delta.mjs',
      'fork/scripts/lib/git.mjs', 'fork/scripts/lib/paths.mjs']) {
      mkdirSync(dirname(join(cwd, file)), {recursive: true});
      copyFileSync(join(repoRoot, file), join(cwd, file));
    }
    writeFileSync(join(cwd, 'fork/DELTA.md'), '## Hooks in upstream files\n\n## Disabled upstream workflows\n');
    writeFileSync(join(cwd, 'README.md'), 'first\n');
    runGit('add', '.');
    commit('base');
    runGit('update-ref', 'refs/remotes/origin/main', 'HEAD');
    writeFileSync(join(cwd, 'README.md'), 'second\n');
    runGit('add', 'README.md');
    commit('change');
    runGit('tag', 'origin/main');
    const result = spawnSync(process.execPath, [join(cwd, 'fork/scripts/check-delta.mjs')], {cwd, encoding: 'utf8'});
    assert.equal(result.status, 1, result.stdout + result.stderr);
    assert.match(result.stderr, /README\.md differs from upstream but is not listed in fork\/DELTA\.md/);
  } finally {
    rmSync(cwd, {recursive: true, force: true});
  }
});
