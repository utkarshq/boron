import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import {tmpdir} from 'node:os';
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

// Runs `git check-ignore -v` in a scratch repository that holds only the given
// `fork/.gitignore`, and reads no user or system Git configuration, no global
// ignore file, and no inherited `GIT_*` variable (an exported `GIT_DIR`, for
// example inside a Git hook, would send Git to the real repository). It
// creates none of the probed files.
function probe(ignoreText, files) {
  const root = mkdtempSync(join(tmpdir(), 'rules-gitignore-'));
  try {
    mkdirSync(join(root, 'fork'));
    writeFileSync(join(root, 'fork', '.gitignore'), ignoreText);
    const emptyConfig = join(root, 'empty-gitconfig');
    writeFileSync(emptyConfig, '');
    const inherited = Object.fromEntries(
      Object.entries(process.env).filter(
        ([name]) => !name.toUpperCase().startsWith('GIT_'),
      ),
    );
    const env = {
      ...inherited,
      GIT_CONFIG_GLOBAL: emptyConfig,
      GIT_CONFIG_NOSYSTEM: '1',
      HOME: root,
      USERPROFILE: root,
      XDG_CONFIG_HOME: join(root, 'xdg'),
    };
    const run = args =>
      spawnSync('git', args, {cwd: root, encoding: 'utf8', env});
    const init = run(['init', '-q']);
    assert.equal(init.status, 0, `git init failed: ${init.stderr}`);
    return files.map(file => {
      const result = run(['check-ignore', '-v', '--no-index', file]);
      const match = /^(.*?):(\d+):(.*?)\t/.exec(result.stdout);
      return {
        file,
        status: result.status,
        source: match ? match[1].replace(/\\/g, '/') : null,
        pattern: match ? match[3] : null,
      };
    });
  } finally {
    rmSync(root, {recursive: true, force: true});
  }
}

test('fork/.gitignore ignores keystores and DPAPI files', () => {
  const text = read('fork/.gitignore');
  for (const {file, status, source, pattern} of probe(text, KEY_FILES)) {
    assert.equal(status, 0, `${file} is not ignored (git exit ${status})`);
    assert.equal(source, 'fork/.gitignore', `${file} is ignored by ${source}`);
    assert.ok(
      pattern && !pattern.startsWith('!'),
      `${file} matches the negated pattern ${pattern}, so it is not ignored`,
    );
  }
  // Control: a negated pattern still makes `git check-ignore -v` exit 0, and
  // the assertions above must see it as a failure.
  const [negated] = probe(`${text}!*.p12\n`, ['fork/a.p12']);
  assert.equal(negated.pattern, '!*.p12');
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
