import assert from 'node:assert/strict';
import {existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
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

const TITLE = String.raw`(?:\s+(?:"[^"]*"|'[^']*'|\([^)]*\)))?`;
const INLINE_LINK = new RegExp(String.raw`\]\(\s*(?:<([^>\n]*)>|((?:[^\s()]|\([^\s()]*\))*))${TITLE}\s*\)`, 'g');
const REFERENCE_DEFINITION = new RegExp(String.raw`^ {0,3}\[[^\]\n]+\]:\s*(?:<([^>\n]*)>|(\S+))${TITLE}\s*$`, 'gm');
const CODE_SPAN = /(`+)(?!`)[^\n]*?(?<!`)\1(?!`)/g;
// A drive path (C:\x), any single-letter scheme, a file: URL, or a path that starts with a slash.
const LOCAL_ABSOLUTE = /^(?:[A-Za-z]:|file:|[\\/])/i;
const SETEXT_UNDERLINE = /^ {0,3}(?:=+|-+)\s*$/;
const NOT_SETEXT_TEXT = /^ {0,3}(?:#{1,6}(?:\s|$)|[-*+](?:\s|$)|>|\||\d+[.)](?:\s|$)|([-*_] *){3,}$)/;

// The marker of a code fence that opens on this line, or null. The info string of a backtick
// fence cannot hold a backtick, so a same-line code span is not a fence.
function openingFence(line) {
  const match = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(line);
  if (!match || (match[1][0] === '`' && match[2].includes('`'))) {
    return null;
  }
  return match[1];
}

// Blanks the lines of every backtick or tilde code fence, the fence lines included.
function withoutFences(text) {
  let fence = null;
  return text
    .split(/\r?\n/)
    .map(line => {
      if (fence === null) {
        fence = openingFence(line);
        return fence === null ? line : '';
      }
      const close = new RegExp(`^ {0,3}${fence[0]}{${fence.length},}\\s*$`);
      if (close.test(line)) {
        fence = null;
      }
      return '';
    })
    .join('\n');
}

// Inline links ignore code spans. Reference definitions are read first from the unchanged text,
// so that a label with a code span, such as [`sync`]: target.md, still counts.
function linkTargets(text) {
  const prose = withoutFences(text);
  const inline = prose.replace(CODE_SPAN, '');
  return [...inline.matchAll(INLINE_LINK), ...prose.matchAll(REFERENCE_DEFINITION)]
    .map(match => match[1] ?? match[2])
    .filter(target => target !== '');
}

function headingSlugs(text) {
  return withoutFences(text)
    .split('\n')
    .filter(line => /^ {0,3}#{1,6} /.test(line))
    .map(line => slug(line.replace(/^ {0,3}#+ /, '').replace(/\s+#+\s*$/, '')));
}

// Line numbers of Setext headings (text over === or ---). The documents use ATX headings,
// and the anchor counting reads only those, so a Setext heading fails the test.
function setextHeadings(text) {
  const lines = withoutFences(text).split('\n');
  const found = [];
  for (let index = 1; index < lines.length; index += 1) {
    if (SETEXT_UNDERLINE.test(lines[index]) && lines[index - 1].trim() !== '' && !NOT_SETEXT_TEXT.test(lines[index - 1])) {
      found.push(index);
    }
  }
  return found;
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
function printedAnchors(root = repoRoot) {
  const inDirectory = (directory, accept) =>
    existsSync(directory) ? readdirSync(directory).filter(accept).map(name => join(directory, name)) : [];
  const scripts = join(root, 'fork', 'scripts');
  const sources = [
    ...(existsSync(scripts) ? scannedFiles(scripts, name => !name.endsWith('.test.mjs')) : []),
    ...inDirectory(join(root, 'fork', 'android'), name => name.endsWith('.gradle')),
    ...inDirectory(join(root, '.github', 'workflows'), name => /^fork-.*\.ya?ml$/.test(name)),
  ];
  const found = new Set();
  for (const source of sources) {
    for (const match of readFileSync(source, 'utf8').matchAll(/fork\/docs\/([A-Za-z0-9_-]+\.md)#([A-Za-z0-9_-]+)/g)) {
      found.add(`fork/docs/${match[1]}#${match[2]}`);
    }
  }
  return [...found].sort();
}

function within(base, path) {
  const fromBase = relative(base, path);
  return fromBase !== '..' && !fromBase.startsWith(`..${sep}`) && !isAbsolute(fromBase);
}

// Problems in one document: broken or outside-the-repository targets, anchors that match no
// heading or several, and Setext headings. Containment is checked on the real path too, so a
// symbolic link or junction cannot lead out of the repository.
function check(file, text, {root = repoRoot, readText = path => readFileSync(path, 'utf8')} = {}) {
  const name = relative(root, file);
  const realRoot = realpathSync(root);
  const broken = [];
  if (existsSync(file) && !within(realRoot, realpathSync(file))) {
    broken.push(`${name}: the document itself resolves outside the repository`);
  }
  for (const line of setextHeadings(text)) {
    broken.push(`${name}: line ${line + 1} is a Setext heading; use a # heading`);
  }
  for (const target of linkTargets(text)) {
    if (LOCAL_ABSOLUTE.test(target)) {
      broken.push(`${name}: ${target} is a local absolute path or a file: target`);
      continue;
    }
    if (/^[a-z][a-z0-9+.-]*:/i.test(target)) {
      continue;
    }
    const [path, anchor] = target.split('#');
    let resolved;
    let wanted;
    try {
      resolved = path === '' ? file : resolve(dirname(file), decodeURI(path));
      wanted = anchor === undefined ? undefined : decodeURI(anchor);
    } catch {
      broken.push(`${name}: ${target} is not a valid link target`);
      continue;
    }
    if (!within(root, resolved) || (existsSync(resolved) && !within(realRoot, realpathSync(resolved)))) {
      broken.push(`${name}: ${target} resolves outside the repository`);
    } else if (resolved !== file && !existsSync(resolved)) {
      broken.push(`${name}: ${target} does not exist`);
    } else if (wanted && resolved.endsWith('.md')) {
      const count = headingSlugs(resolved === file ? text : readText(resolved)).filter(item => item === wanted).length;
      if (count === 0) {
        broken.push(`${name}: ${target} names no heading`);
      } else if (count > 1) {
        broken.push(`${name}: ${target} matches ${count} headings`);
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

function scratchRepo(t) {
  const scratch = mkdtempSync(join(tmpdir(), 'phoneagent-links-'));
  t.after(() => rmSync(scratch, {recursive: true, force: true}));
  return scratch;
}

test('drive paths, absolute paths, and file: targets fail', () => {
  const file = join(repoRoot, 'fork', 'docs', 'sample.md');
  const text = [
    '[drive](C:\\Windows\\win.ini) [slash](c:/x.md) [url](file:///etc/passwd) [root](/etc/passwd)',
    '[unc](\\\\server\\share\\x.md) [angle](<D:\\Users\\x.md>) [ok](privacy.md)',
  ].join('\n');
  const broken = check(file, text);
  assert.equal(broken.length, 6, broken.join('\n'));
  for (const message of broken) {
    assert.match(message, /is a local absolute path or a file: target/);
  }
});

test('a symbolic link or junction that leaves the repository fails', t => {
  const scratch = scratchRepo(t);
  const root = join(scratch, 'repo');
  const outside = join(scratch, 'outside');
  mkdirSync(join(root, 'docs'), {recursive: true});
  mkdirSync(outside);
  writeFileSync(join(outside, 'secret.md'), '# Secret\n');
  writeFileSync(join(root, 'docs', 'local.md'), '# Local\n');
  try {
    symlinkSync(outside, join(root, 'docs', 'link'), 'junction');
  } catch (error) {
    t.skip(`cannot create a directory link here: ${error.code}`);
    return;
  }
  const page = join(root, 'docs', 'page.md');
  const broken = check(page, '[a](link/secret.md) [b](local.md)', {root});
  assert.equal(broken.length, 1, broken.join('\n'));
  assert.match(broken[0], /link\/secret\.md resolves outside the repository/);
  try {
    symlinkSync(join(outside, 'secret.md'), join(root, 'docs', 'linked.md'), 'file');
  } catch (error) {
    t.diagnostic(`the linked-document fixture is skipped: ${error.code}`);
    return;
  }
  const linked = join(root, 'docs', 'linked.md');
  assert.deepEqual(check(linked, '# Secret\n', {root}), ['docs/linked.md: the document itself resolves outside the repository'.replace(/\//g, sep)]);
});

test('a reference definition whose label holds a code span is checked', () => {
  const file = join(repoRoot, 'fork', 'docs', 'sample.md');
  const broken = check(file, ['See [`sync`] for the steps.', '', '[`sync`]: missing.md'].join('\n'));
  assert.equal(broken.length, 1, broken.join('\n'));
  assert.match(broken[0], /missing\.md does not exist/);
});

test('a same-line code span is not a fence', () => {
  const file = join(repoRoot, 'fork', 'docs', 'sample.md');
  const broken = check(file, ['```code``` opens this line, and the text after it is prose.', '', '[gone](missing.md)', '', '## Same', '## Same', '[a](#same)'].join('\n'));
  assert.equal(broken.length, 2, broken.join('\n'));
  assert.match(broken[0], /missing\.md does not exist/);
  assert.match(broken[1], /#same matches 2 headings/);
});

test('a Setext heading fails with a message that asks for a # heading', () => {
  const file = join(repoRoot, 'fork', 'docs', 'sample.md');
  const broken = check(file, ['Title', '=====', '', 'Sub title', '---', '', '- item', '---', '', '| a |', '|---|'].join('\n'));
  assert.equal(broken.length, 2, broken.join('\n'));
  assert.match(broken[0], /line 2 is a Setext heading; use a # heading/);
  assert.match(broken[1], /line 5 is a Setext heading; use a # heading/);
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

test('the printed doc anchors are found by scanning scripts, Gradle files, and workflows', t => {
  const found = printedAnchors();
  for (const reference of [
    'fork/docs/maintaining.md#sync-with-upstream',
    'fork/docs/maintaining.md#release',
    'fork/docs/maintaining.md#key-backup-drill',
    'fork/docs/maintaining.md#refresh-the-fork-patch',
  ]) {
    assert.ok(found.includes(reference), `${reference} is not found by the scan`);
  }
  // Each input category has its own anchor, so a scan that drops one of them fails here.
  const root = scratchRepo(t);
  const write = (file, content) => {
    mkdirSync(join(root, file, '..'), {recursive: true});
    writeFileSync(join(root, file), content);
  };
  write('fork/scripts/nested/print.mjs', "console.log('see fork/docs/a.md#from-script.');\n");
  write('fork/scripts/print.test.mjs', "// fork/docs/a.md#from-test\n");
  write('fork/android/app.gradle', 'throw new GradleException("use fork/docs/b.md#from-gradle")\n');
  write('fork/android/notes.txt', 'fork/docs/b.md#from-text-file\n');
  write('.github/workflows/fork-x.yml', 'run: echo "fork/docs/c.md#from-workflow)"\n');
  write('.github/workflows/other.yml', 'run: echo "fork/docs/c.md#from-other-workflow"\n');
  assert.deepEqual(printedAnchors(root), [
    'fork/docs/a.md#from-script',
    'fork/docs/b.md#from-gradle',
    'fork/docs/c.md#from-workflow',
  ]);
});