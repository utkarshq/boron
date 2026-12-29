import assert from 'node:assert/strict';
import {existsSync, readdirSync, readFileSync} from 'node:fs';
import {dirname, isAbsolute, join, relative, resolve, sep} from 'node:path';
import {test} from 'node:test';
import {REFRESH_DOC} from '../scripts/lib/patches.mjs';
import {forkDir, repoRoot} from '../scripts/lib/paths.mjs';

const SKIPPED_DIRECTORIES = new Set(['generated', 'plans', 'specs']);

function markdownFiles(directory) {
  const found = [];
  for (const entry of readdirSync(directory, {withFileTypes: true})) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      if (!SKIPPED_DIRECTORIES.has(entry.name)) {
        found.push(...markdownFiles(path));
      }
    } else if (entry.name.endsWith('.md')) {
      found.push(path);
    }
  }
  return found;
}

function slug(heading) {
  return heading
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\s_-]/gu, '')
    .replace(/\s/g, '-');
}

const FENCE_OPEN = /^ {0,3}(`{3,}|~{3,})/;
const TITLE = String.raw`(?:\s+(?:"[^"]*"|'[^']*'|\([^)]*\)))?`;
const INLINE_LINK = new RegExp(String.raw`\]\(\s*(?:<([^>\n]*)>|((?:[^\s()]|\([^\s()]*\))*))${TITLE}\s*\)`, 'g');
const REFERENCE_DEFINITION = new RegExp(String.raw`^ {0,3}\[[^\]\n]+\]:\s*(?:<([^>\n]*)>|(\S+))${TITLE}\s*$`, 'gm');

// Blanks the lines of every backtick or tilde code fence, the fence lines included.
function withoutFences(text) {
  let fence = null;
  return text
    .split(/\r?\n/)
    .map(line => {
      if (fence === null) {
        const open = FENCE_OPEN.exec(line);
        if (open) {
          fence = open[1];
          return '';
        }
        return line;
      }
      const close = new RegExp(`^ {0,3}${fence[0]}{${fence.length},}\\s*$`);
      if (close.test(line)) {
        fence = null;
      }
      return '';
    })
    .join('\n');
}

function linkTargets(text) {
  const prose = withoutFences(text).replace(/`[^`\n]*`/g, '');
  return [...prose.matchAll(INLINE_LINK), ...prose.matchAll(REFERENCE_DEFINITION)]
    .map(match => match[1] ?? match[2])
    .filter(target => target !== '');
}

function headingSlugs(text) {
  return withoutFences(text)
    .split('\n')
    .filter(line => /^ {0,3}#{1,6} /.test(line))
    .map(line => slug(line.replace(/^ {0,3}#+ /, '').replace(/\s+#+\s*$/, '')));
}

function scannedFiles(directory, accept) {
  const found = [];
  for (const entry of readdirSync(directory, {withFileTypes: true})) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      if (entry.name !== 'node_modules') {
        found.push(...scannedFiles(path, accept));
      }
    } else if (accept(entry.name)) {
      found.push(path);
    }
  }
  return found;
}

// The doc anchors that scripts, Gradle files, and workflows print, as `fork/docs/<file>.md#<anchor>`.
function printedAnchors() {
  const sources = [
    ...scannedFiles(join(forkDir, 'scripts'), name => !name.endsWith('.test.mjs')),
    ...readdirSync(join(forkDir, 'android'))
      .filter(name => name.endsWith('.gradle'))
      .map(name => join(forkDir, 'android', name)),
    ...readdirSync(join(repoRoot, '.github', 'workflows'))
      .filter(name => /^fork-.*\.ya?ml$/.test(name))
      .map(name => join(repoRoot, '.github', 'workflows', name)),
  ];
  const found = new Set();
  for (const source of sources) {
    for (const match of readFileSync(source, 'utf8').matchAll(/fork\/docs\/([A-Za-z0-9_-]+\.md)#([A-Za-z0-9_-]+)/g)) {
      found.add(`fork/docs/${match[1]}#${match[2]}`);
    }
  }
  return [...found].sort();
}
function check(file, text, readText = path => readFileSync(path, 'utf8')) {
  const broken = [];
  for (const target of linkTargets(text)) {
    if (/^[a-z][a-z0-9+.-]*:/i.test(target)) {
      continue;
    }
    const [path, anchor] = target.split('#');
    const resolved = path === '' ? file : resolve(dirname(file), decodeURI(path));
    const fromRoot = relative(repoRoot, resolved);
    if (fromRoot.startsWith('..') || isAbsolute(fromRoot)) {
      broken.push(`${relative(repoRoot, file)}: ${target} resolves outside the repository`);
    } else if (resolved !== file && !existsSync(resolved)) {
      broken.push(`${relative(repoRoot, file)}: ${target} does not exist`);
    } else if (anchor && resolved.endsWith('.md')) {
      const wanted = decodeURI(anchor);
      const count = headingSlugs(resolved === file ? text : readText(resolved)).filter(item => item === wanted).length;
      if (count === 0) {
        broken.push(`${relative(repoRoot, file)}: ${target} names no heading`);
      } else if (count > 1) {
        broken.push(`${relative(repoRoot, file)}: ${target} matches ${count} headings`);
      }
    }
  }
  return broken;
}
const files = [join(repoRoot, '.github', 'README.md'), ...markdownFiles(forkDir)];

test('slug follows GitHub heading anchors', () => {
  assert.equal(slug('Galaxy Tab S9+: Loyal 6GB (owner)'), 'galaxy-tab-s9-loyal-6gb-owner');
  assert.equal(slug('Upstream services in fork builds'), 'upstream-services-in-fork-builds');
});

test('relative links in the fork docs point at existing files and headings', () => {
  const broken = files.flatMap(file => check(file, readFileSync(file, 'utf8')));
  assert.deepEqual(broken, []);
});

test('links with titles, angle brackets, and reference definitions are checked', () => {
  const text = [
    'A [titled](a.md "A title") link, an [angle](<b c.md>) link, and a [single](e.md \'T\') one.',
    'A [parenthesized](f.md (T)) title and a [plain](g.md#top) link.',
    '',
    '[ref]: d.md "Reference title"',
    '[other]: <h i.md>',
  ].join('\n');
  assert.deepEqual([...linkTargets(text)].sort(), ['a.md', 'b c.md', 'd.md', 'e.md', 'f.md', 'g.md#top', 'h i.md']);
});

test('headings and links inside code fences are ignored', () => {
  const text = [
    '# Real heading',
    '[real](real.md)',
    '```md',
    '# Fenced heading',
    '[gone](gone.md)',
    '```',
    '~~~',
    '## Tilde heading',
    '[gone](tilde.md)',
    '~~~',
    '````',
    '```',
    '### Inner heading',
    '````',
    '[after](after.md)',
  ].join('\n');
  assert.deepEqual(headingSlugs(text), ['real-heading']);
  assert.deepEqual([...linkTargets(text)].sort(), ['after.md', 'real.md']);
});

test('a link target outside the repository fails', () => {
  const file = join(repoRoot, 'fork', 'docs', 'sample.md');
  const outside = relative(dirname(file), dirname(repoRoot)).split(sep).join('/');
  assert.ok(existsSync(resolve(dirname(file), outside)), 'the sample target exists');
  const broken = check(file, `[up](${outside}) [ok](privacy.md)`);
  assert.equal(broken.length, 1);
  assert.match(broken[0], /outside the repository/);
});

test('an anchor that matches two headings fails', () => {
  const file = join(repoRoot, 'fork', 'docs', 'sample.md');
  const broken = check(file, ['# Top', '## Same', 'text', '## Same', '', '[a](#same) [b](#top)'].join('\n'));
  assert.equal(broken.length, 1);
  assert.match(broken[0], /#same matches 2 headings/);
});

test('the doc anchors that scripts and workflows print exist', () => {
  const references = new Set([
    REFRESH_DOC,
    'fork/docs/maintaining.md#release',
    'fork/docs/maintaining.md#sync-with-upstream',
    'fork/docs/maintaining.md#upstream-services-in-fork-builds',
    ...printedAnchors(),
  ]);
  for (const reference of references) {
    const [path, anchor] = reference.split('#');
    const count = headingSlugs(readFileSync(join(repoRoot, path), 'utf8')).filter(item => item === anchor).length;
    assert.equal(count, 1, `${reference} names ${count} headings`);
  }
});

test('the printed doc anchors are found by scanning scripts, Gradle files, and workflows', () => {
  const found = printedAnchors();
  for (const reference of [
    'fork/docs/maintaining.md#sync-with-upstream',
    'fork/docs/maintaining.md#release',
    'fork/docs/maintaining.md#key-backup-drill',
    'fork/docs/maintaining.md#refresh-the-fork-patch',
  ]) {
    assert.ok(found.includes(reference), `${reference} is not found by the scan`);
  }
});