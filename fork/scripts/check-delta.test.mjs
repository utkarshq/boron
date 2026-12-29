import assert from 'node:assert/strict';
import {execFileSync, spawnSync} from 'node:child_process';
import {copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join} from 'node:path';
import {test} from 'node:test';
import {repoRoot} from './lib/paths.mjs';

const command = join(repoRoot, 'fork/scripts/check-delta.mjs');
const bash = process.platform === 'win32' ? process.env.FORK_TEST_BASH : 'bash';
const withoutGitEnv = env => Object.fromEntries(Object.entries(env).filter(([name]) => !name.toUpperCase().startsWith('GIT_')));
const cleanEnv = withoutGitEnv(process.env);
const runScratchGit = (cwd, args, env = process.env) =>
  execFileSync('git', args, {cwd, env: withoutGitEnv(env), stdio: 'pipe', encoding: 'utf8'}).trim();
const runScratchDelta = (cwd, args, env = process.env) =>
  spawnSync(process.execPath, [join(cwd, 'fork/scripts/check-delta.mjs'), ...args], {cwd, env: withoutGitEnv(env), encoding: 'utf8'});

test('scratch Git operations ignore inherited Git environment variables', () => {
  const cwd = mkdtempSync(join(tmpdir(), 'phoneagent-delta-env-'));
  const other = mkdtempSync(join(tmpdir(), 'phoneagent-delta-other-'));
  try {
    for (const dir of [cwd, other]) {
      runScratchGit(dir, ['init', '-q'], cleanEnv);
      writeFileSync(join(dir, 'object'), 'identical\n');
      runScratchGit(dir, ['hash-object', '-w', 'object'], cleanEnv);
    }
    const hash = runScratchGit(cwd, ['hash-object', 'object'], cleanEnv);
    runScratchGit(cwd, ['update-ref', 'refs/test/sentinel', hash], {...cleanEnv, GIT_DIR: join(other, '.git')});
    assert.equal(existsSync(join(other, '.git', 'refs', 'test', 'sentinel')), false, 'other repository must not change');
    assert.equal(runScratchGit(cwd, ['show-ref', '--verify', '--hash', 'refs/test/sentinel'], cleanEnv), hash);
  } finally {
    rmSync(cwd, {recursive: true, force: true});
    rmSync(other, {recursive: true, force: true});
  }
});

test('watch rejects workflow names ending with a newline in both filters', () => {
  const watch = readFileSync(join(repoRoot, '.github/workflows/fork-upstream-watch.yml'), 'utf8');
  assert.equal((watch.match(/test\("\^\[A-Za-z0-9\._\/-\]\+\\\\z"\)/g) || []).length, 2);
});

test('watch only prints None when no workflow name was omitted', {skip: !bash}, () => {
  const watch = readFileSync(join(repoRoot, '.github/workflows/fork-upstream-watch.yml'), 'utf8').replace(/\r\n/g, '\n');
  const marker = '            echo "Incoming workflow changes:"\n            echo\n';
  const markerPos = watch.indexOf(marker);
  const start = markerPos + marker.length;
  const end = watch.indexOf('            if (( omitted > 0 ));', start);
  assert.ok(markerPos >= 0 && end > start);
  const snippet = watch.slice(start, end);
  for (const [workflows, omitted, expected] of [['', '2', ''], ['', '0', 'None.\n'], ['- safe', '2', '- safe\n']]) {
    const result = spawnSync(bash, ['-c', snippet], {env: {...cleanEnv, workflows, omitted}, encoding: 'utf8'});
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.stdout.replace(/\r\n/g, '\n'), expected);
  }
});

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
  const other = mkdtempSync(join(tmpdir(), 'phoneagent-delta-other-'));
  const runGit = (...args) => runScratchGit(cwd, args);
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
    const baseId = runGit('rev-parse', 'HEAD');
    for (const baseRef of ['refs/remotes/origin/main', baseId]) {
      const cleanResult = runScratchDelta(cwd, ['--base', baseRef]);
      assert.equal(cleanResult.status, 0, cleanResult.stdout + cleanResult.stderr);
      assert.match(cleanResult.stdout, /Delta guard passed\./);
    }
    writeFileSync(join(cwd, 'README.md'), 'second\n');
    runGit('add', 'README.md');
    commit('change');
    runGit('update-ref', 'refs/tags/origin/main', 'HEAD');
    const normal = runScratchDelta(cwd, []);
    assert.equal(normal.status, 1, normal.stdout + normal.stderr);
    assert.match(normal.stderr, /README\.md differs from upstream but is not listed in fork\/DELTA\.md/);
    runGit('update-ref', '-d', 'refs/remotes/origin/main');
    runGit('update-ref', 'refs/tags/refs/remotes/origin/main', 'HEAD');
    const missing = runScratchDelta(cwd, ['--base', 'refs/remotes/origin/main']);
    assert.equal(missing.status, 1, missing.stdout + missing.stderr);
    assert.match(missing.stderr, /git show-ref --verify --hash refs\/remotes\/origin\/main failed: /);
    runGit('update-ref', 'refs/remotes/origin/main', baseId);
    runScratchGit(other, ['init', '-q'], cleanEnv);
    const result = runScratchDelta(cwd, [], {...cleanEnv, GIT_DIR: join(other, '.git')});
    assert.equal(result.status, 1, result.stdout + result.stderr);
    assert.match(result.stderr, /README\.md differs from upstream but is not listed in fork\/DELTA\.md/);
    assert.equal(existsSync(join(other, '.git', 'refs', 'remotes', 'origin', 'main')), false);
  } finally {
    rmSync(cwd, {recursive: true, force: true});
    rmSync(other, {recursive: true, force: true});
  }
});
