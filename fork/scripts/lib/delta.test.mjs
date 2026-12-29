import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {test} from 'node:test';
import {checkDelta, isForkOwned, parseDelta} from './delta.mjs';
import {git, splitNul} from './git.mjs';
import {forkDir} from './paths.mjs';

const DELTA = [
  '# Upstream delta',
  '',
  '## Hooks in upstream files',
  '',
  '| File | Hook | Upstream PR |',
  '|---|---|---|',
  '| `AGENTS.md` | pointer | No |',
  '| `metro.config.js` | wrapper | No |',
  '',
  '## Disabled upstream workflows',
  '',
  '| Workflow file | Name | Why it is disabled |',
  '|---|---|---|',
  '| `.github/workflows/ci.yml` | CI Pipeline | fork CI |',
  '',
].join('\n');

const base = {
  changedPaths: ['AGENTS.md', 'metro.config.js', 'fork/STATUS.md', '.github/workflows/fork-checks.yml'],
  workflowFiles: ['.github/workflows/ci.yml', '.github/workflows/fork-checks.yml'],
};

test('isForkOwned covers exactly the fork-owned paths', () => {
  assert.equal(isForkOwned('fork/DELTA.md'), true);
  assert.equal(isForkOwned('.github/README.md'), true);
  assert.equal(isForkOwned('.github/workflows/fork-apk.yml'), true);
  assert.equal(isForkOwned('.github/workflows/ci.yml'), false);
  assert.equal(isForkOwned('.github/workflows/nested/fork-x.yml'), false);
  assert.equal(isForkOwned('forked/file.js'), false);
  assert.equal(isForkOwned('README.md'), false);
});

test('parseDelta reads both tables', () => {
  assert.deepEqual(parseDelta(DELTA), {
    hooks: ['AGENTS.md', 'metro.config.js'],
    disabledWorkflows: ['.github/workflows/ci.yml'],
  });
});

test('parseDelta rejects a missing section and duplicate rows', () => {
  assert.throws(() => parseDelta('## Hooks in upstream files\n'), /Disabled upstream workflows/);
  assert.throws(() => parseDelta(DELTA.replace('| `metro.config.js`', '| `AGENTS.md`')), /twice/);
});

test('parseDelta ignores rows inside fenced code and HTML comments', () => {
  const markdown = [
    '## Hooks in upstream files',
    '| `real.js` | real |',
    '```md',
    '## Disabled upstream workflows',
    '| `fake-fenced.yml` | fake |',
    '```',
    '~~~~',
    '| `fake-tilde.js` | fake |',
    '~~~',
    '| `still-fenced.js` | fake |',
    '~~~~',
    '<!--',
    '## Disabled upstream workflows',
    '| `fake-comment.yml` | fake |',
    '-->',
    '| `inline.js` | <!-- hidden -->',
    '| `real2.js` | real |',
    '## Disabled upstream workflows',
    '| `.github/workflows/ci.yml` | real |',
  ].join('\n');
  assert.deepEqual(parseDelta(markdown), {
    hooks: ['real.js', 'real2.js'],
    disabledWorkflows: ['.github/workflows/ci.yml'],
  });
  assert.throws(() => parseDelta('## Hooks in upstream files\n\x60\x60\x60\n## Disabled upstream workflows\n\x60\x60\x60'), /missing/);
});

test('parseDelta keeps fences open after non-ASCII or non-horizontal whitespace', () => {
  for (const suffix of ['\u00a0', '\f']) {
    const markdown = [
      '## Hooks in upstream files',
      '```',
      '```' + suffix,
      '| `hidden.js` | hidden |',
      '```',
      '| `real.js` | real |',
      '## Disabled upstream workflows',
    ].join('\n');
    assert.deepEqual(parseDelta(markdown), {hooks: ['real.js'], disabledWorkflows: []});
  }
});

test('checkDelta rejects a fork-owned workflow listed as disabled', () => {
  const path = '.github/workflows/fork-checks.yml';
  for (const workflowFiles of [[], [path]]) {
    assert.deepEqual(checkDelta({changedPaths: [], workflowFiles, delta: {hooks: [], disabledWorkflows: [path]}}), [
      `${path} is fork-owned and must not be listed as a disabled workflow`,
    ]);
  }
});

test('checkDelta passes when hooks and workflows match', () => {
  assert.deepEqual(checkDelta({...base, delta: parseDelta(DELTA)}), []);
});

test('checkDelta reports an unlisted upstream change', () => {
  const changedPaths = [...base.changedPaths, 'src/App.tsx'];
  assert.deepEqual(checkDelta({...base, changedPaths, delta: parseDelta(DELTA)}), [
    'src/App.tsx differs from upstream but is not listed in fork/DELTA.md',
  ]);
});

test('checkDelta reports a listed hook that no longer differs', () => {
  assert.deepEqual(checkDelta({...base, changedPaths: ['AGENTS.md'], delta: parseDelta(DELTA)}), [
    'metro.config.js is listed in fork/DELTA.md but does not differ from upstream',
  ]);
});

test('checkDelta reports an unlisted upstream workflow and a stale disabled entry', () => {
  const workflowFiles = ['.github/workflows/new.yml', '.github/workflows/fork-checks.yml'];
  const failures = checkDelta({...base, workflowFiles, delta: parseDelta(DELTA)});
  assert.equal(failures.length, 2);
  assert.match(failures[0], /^\.github\/workflows\/new\.yml is an upstream workflow/);
  assert.match(failures[1], /^\.github\/workflows\/ci\.yml is listed as a disabled workflow but is not in the tree/);
});

test('checkDelta rejects fork-owned paths listed as hooks', () => {
  const delta = {hooks: ['fork/AGENTS.md'], disabledWorkflows: []};
  assert.deepEqual(checkDelta({changedPaths: ['fork/AGENTS.md'], workflowFiles: [], delta}), [
    'fork/AGENTS.md is fork-owned and must not be listed as a hook',
  ]);
});

test('the committed fork/DELTA.md lists exactly the upstream workflows in the tree', () => {
  const delta = parseDelta(readFileSync(join(forkDir, 'DELTA.md'), 'utf8'));
  assert.ok(delta.hooks.includes('AGENTS.md'));
  const upstreamWorkflows = splitNul(git(['ls-tree', '-r', '--name-only', '-z', 'HEAD', '--', '.github/workflows']))
    .filter(path => !isForkOwned(path))
    .sort();
  assert.ok(upstreamWorkflows.length > 0);
  assert.deepEqual([...delta.disabledWorkflows].sort(), upstreamWorkflows);
});
