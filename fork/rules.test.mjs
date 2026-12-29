import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {readFileSync, readdirSync} from 'node:fs';
import {join} from 'node:path';
import {test} from 'node:test';
import {forkDir, repoRoot} from './scripts/lib/paths.mjs';

const KEY_FILES = [
  'fork/a.p12',
  'fork/sub/b.jks',
  'fork/c.keystore',
  'fork/password.dpapi',
];

// A short name such as `origin/app` also names a tag or a local branch of
// that name, and Git resolves those first. Commands use full ref names.
const SHORT_REMOTE_REF = /(?<![\w/])(origin|upstream)\/(main|app)\b/g;

function read(path) {
  return readFileSync(join(repoRoot, path), 'utf8');
}

function lineOf(text, index) {
  return text.slice(0, index).split('\n').length;
}

test('fork/.gitignore ignores keystores and DPAPI files', () => {
  for (const file of KEY_FILES) {
    const result = spawnSync('git', ['check-ignore', '-v', file], {
      cwd: repoRoot,
      encoding: 'utf8',
    });
    assert.equal(
      result.status,
      0,
      `${file} is not ignored (git exit ${result.status}): ${result.stderr}`,
    );
    const source = result.stdout.split(':')[0].replace(/\\/g, '/');
    assert.equal(
      source,
      'fork/.gitignore',
      `${file} is ignored by ${source}, not by a pattern in fork/.gitignore`,
    );
  }
});

test('the procedures name remote branches by their full ref names', () => {
  const files = [
    'fork/AGENTS.md',
    '.github/README.md',
    ...readdirSync(join(forkDir, 'docs'))
      .filter(name => name.endsWith('.md'))
      .map(name => `fork/docs/${name}`),
  ];
  const found = [];
  for (const file of files) {
    const text = read(file);
    for (const match of text.matchAll(SHORT_REMOTE_REF)) {
      found.push(`${file}:${lineOf(text, match.index)}: ${match[0]}`);
    }
  }
  assert.deepEqual(
    found,
    [],
    'use refs/remotes/<remote>/<branch> or a commit ID resolved from it',
  );
});

test('fork/AGENTS.md has at most 120 lines', () => {
  const lines = read('fork/AGENTS.md').replace(/\n$/, '').split('\n');
  assert.ok(lines.length <= 120, `fork/AGENTS.md has ${lines.length} lines`);
});
