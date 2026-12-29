import assert from 'node:assert/strict';
import {existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, symlinkSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, isAbsolute, join, relative, resolve, sep} from 'node:path';
import {test} from 'node:test';
import {REFRESH_DOC} from '../scripts/lib/patches.mjs';
import {forkDir, repoRoot} from '../scripts/lib/paths.mjs';

const SKIPPED_DIRECTORIES = new Set(['generated', 'plans', 'specs']);

function within(base, path) {
  const fromBase = relative(base, path);
  return fromBase !== '..' && !fromBase.startsWith(`..${sep}`) && !isAbsolute(fromBase);
}

// Fails, naming the path, when a path that exists leaves the repository on its real path
// (a symbolic link or junction). Every walk and every read calls this first.
function assertInside(root, path) {
  const lexical = within(root, path);
  if (!lexical || (existsSync(path) && !within(realpathSync(root), realpathSync(path)))) {
    throw new Error(`${relative(root, path)} resolves outside the repository`);
  }
}

function readInside(root, path) {
  assertInside(root, path);
  return readFileSync(path, 'utf8');
}

// The entries of a folder, each checked before the caller looks at it.
function entriesInside(root, directory) {
  assertInside(root, directory);
  return readdirSync(directory, {withFileTypes: true}).map(entry => {
    const path = join(directory, entry.name);
    assertInside(root, path);
    return {entry, path};
  });
}

function markdownFiles(directory, root = repoRoot) {
  const found = [];
  for (const {entry, path} of entriesInside(root, directory)) {
    if (entry.isDirectory()) {
      if (!SKIPPED_DIRECTORIES.has(entry.name)) {
        found.push(...markdownFiles(path, root));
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

function scannedFiles(directory, accept, root) {
  const found = [];
  for (const {entry, path} of entriesInside(root, directory)) {
    if (entry.isDirectory()) {
      if (entry.name !== 'node_modules') {
        found.push(...scannedFiles(path, accept, root));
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
    existsSync(directory) ? entriesInside(root, directory).filter(({entry}) => accept(entry.name)).map(({path}) => path) : [];
  const scripts = join(root, 'fork', 'scripts');
  const sources = [
    ...(existsSync(scripts) ? scannedFiles(scripts, name => !name.endsWith('.test.mjs'), root) : []),
    ...inDirectory(join(root, 'fork', 'android'), name => name.endsWith('.gradle')),
    ...inDirectory(join(root, '.github', 'workflows'), name => /^fork-.*\.ya?ml$/.test(name)),
  ];
  const found = new Set();
  for (const source of sources) {
    for (const match of readInside(root, source).matchAll(/fork\/docs\/([A-Za-z0-9_-]+\.md)#([A-Za-z0-9_-]+)/g)) {
      found.add(`fork/docs/${match[1]}#${match[2]}`);
    }
  }
  return [...found].sort();
}

// Problems in one document: broken or outside-the-repository targets, anchors that match no
// heading or several, and Setext headings in the document or in a target that is read for an
// anchor. Containment is checked on the real path too, so a symbolic link or junction cannot
// lead out of the repository, and a target is read only after that check.
function check(file, text, {root = repoRoot, readText = path => readInside(root, path)} = {}) {
  const name = relative(root, file);
  const realRoot = realpathSync(root);
  const broken = [];
  if (existsSync(file) && !within(realRoot, realpathSync(file))) {
    broken.push(`${name}: the document itself resolves outside the repository`);
  }
  for (const line of setextHeadings(text)) {
    broken.push(`${name}: line ${line + 1} is a Setext heading; use a # heading`);
  }
  const targetsWithSetext = new Set();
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
      const targetText = resolved === file ? text : readText(resolved);
      const setext = resolved === file ? [] : setextHeadings(targetText);
      if (setext.length > 0) {
        if (!targetsWithSetext.has(resolved)) {
          targetsWithSetext.add(resolved);
          broken.push(`${name}: ${relative(root, resolved)} has a Setext heading at line ${setext[0] + 1}; use a # heading`);
        }
        continue;
      }
      const count = headingSlugs(targetText).filter(item => item === wanted).length;
      if (count === 0) {
        broken.push(`${name}: ${target} names no heading`);
      } else if (count > 1) {
        broken.push(`${name}: ${target} matches ${count} headings`);
      }
    }
  }
  return broken;
}
function documents() {
  return [join(repoRoot, '.github', 'README.md'), ...markdownFiles(forkDir)];
}

test('slug follows GitHub heading anchors', () => {
  assert.equal(slug('Galaxy Tab S9+: Loyal 6GB (owner)'), 'galaxy-tab-s9-loyal-6gb-owner');
  assert.equal(slug('Upstream services in fork builds'), 'upstream-services-in-fork-builds');
});

test('relative links in the fork docs point at existing files and headings', () => {
  const broken = documents().flatMap(file => check(file, readInside(repoRoot, file)));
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

// Creates a link. Only a file symbolic link on Windows may fail for lack of the privilege
// (EPERM or EACCES); it returns false then. Every other error, and every error for a junction
// or any other type, is thrown, so a junction fixture can never be skipped.
function tryLink(target, path, type, {create = symlinkSync, platform = process.platform} = {}) {
  try {
    create(target, path, type);
    return true;
  } catch (error) {
    if (type === 'file' && platform === 'win32' && (error.code === 'EPERM' || error.code === 'EACCES')) {
      return false;
    }
    throw error;
  }
}

test('only a Windows file symbolic link may be skipped for a missing privilege', () => {
  const denied = code => () => {
    throw Object.assign(new Error(code), {code});
  };
  const options = (code, platform = 'win32') => ({create: denied(code), platform});
  // A file link on Windows without the privilege is skipped.
  assert.equal(tryLink('a', 'b', 'file', options('EPERM')), false);
  assert.equal(tryLink('a', 'b', 'file', options('EACCES')), false);
  // A junction or any other type never is, no other error is, and no other platform is.
  for (const type of ['junction', 'dir']) {
    assert.throws(() => tryLink('a', 'b', type, options('EPERM')), /EPERM/);
    assert.throws(() => tryLink('a', 'b', type, options('EACCES')), /EACCES/);
  }
  assert.throws(() => tryLink('a', 'b', 'file', options('ENOENT')), /ENOENT/);
  assert.throws(() => tryLink('a', 'b', 'file', options('EPERM', 'linux')), /EPERM/);
  assert.equal(tryLink('a', 'b', 'file', {create: () => undefined, platform: 'win32'}), true);
});
// A scratch repository with one document, script, Gradle file, and workflow, beside a folder
// outside it that holds a document and a script.
function scratchTree(t) {
  const scratch = scratchRepo(t);
  const root = join(scratch, 'repo');
  const outside = join(scratch, 'outside');
  const write = (base, file, content) => {
    mkdirSync(join(base, file, '..'), {recursive: true});
    writeFileSync(join(base, file), content);
  };
  write(root, 'docs/local.md', '# Local\n');
  write(root, 'fork/docs/ok.md', '# Ok\n');
  write(root, 'fork/scripts/ok.mjs', "console.log('fork/docs/a.md#ok');\n");
  write(root, 'fork/android/app.gradle', '// fork/docs/b.md#ok\n');
  write(root, '.github/workflows/fork-ok.yml', '# fork/docs/c.md#ok\n');
  write(root, '.github/README.md', '# Readme\n');
  write(outside, 'secret.md', '# Secret\n');
  write(outside, 'leak.mjs', "console.log('fork/docs/leak.md#leak');\n");
  write(outside, 'leak.gradle', '// fork/docs/leak.md#leak\n');
  write(outside, 'fork-leak.yml', '# fork/docs/leak.md#leak\n');
  return {root, outside};
}

test('a symbolic link or junction that leaves the repository fails', t => {
  const {root, outside} = scratchTree(t);
  mkdirSync(join(root, 'docs'), {recursive: true});
  tryLink(outside, join(root, 'docs', 'link'), 'junction');
  const broken = check(join(root, 'docs', 'page.md'), '[a](link/secret.md) [b](local.md)', {root});
  assert.equal(broken.length, 1, broken.join('\n'));
  assert.match(broken[0], /link\/secret\.md resolves outside the repository/);
});

test('a document that is a symbolic link to a file outside the repository fails', t => {
  const {root, outside} = scratchTree(t);
  const linked = join(root, 'docs', 'linked.md');
  if (!tryLink(join(outside, 'secret.md'), linked, 'file')) {
    t.skip('cannot create a file symbolic link without the Windows privilege');
    return;
  }
  assert.deepEqual(check(linked, '# Secret\n', {root}), [`${join('docs', 'linked.md')}: the document itself resolves outside the repository`]);
  assert.throws(() => markdownFiles(join(root, 'docs'), root), /docs[\\/]linked\.md resolves outside the repository/);
});

test('the document walker fails on a directory link that leaves the repository', t => {
  const {root, outside} = scratchTree(t);
  tryLink(outside, join(root, 'fork', 'docs', 'leak'), 'junction');
  assert.throws(() => markdownFiles(join(root, 'fork'), root), /fork[\\/]docs[\\/]leak resolves outside the repository/);
});

test('the script, Gradle, and workflow scanner fails on a link that leaves the repository', t => {
  for (const [name, directory] of [
    ['a script folder', ['fork', 'scripts', 'leak']],
    ['the Gradle folder', ['fork', 'android']],
    ['the workflow folder', ['.github', 'workflows']],
  ]) {
    const {root, outside} = scratchTree(t);
    const link = join(root, ...directory);
    if (directory.length === 2) {
      rmSync(link, {recursive: true, force: true});
    }
    tryLink(outside, link, 'junction');
    assert.throws(() => printedAnchors(root), new RegExp(`${directory.join('[\\\\/]').replace(/\./g, '\\.')} resolves outside the repository`), name);
  }
});

test('a Setext heading in a link target fails', () => {
  const file = join(repoRoot, 'fork', 'docs', 'sample.md');
  const target = join(repoRoot, 'fork', 'docs', 'privacy.md');
  const readText = path => (path === target ? '# Same\n\nSame\n=====\n' : readFileSync(path, 'utf8'));
  const broken = check(file, '[a](privacy.md#same)', {readText});
  assert.equal(broken.length, 1, broken.join('\n'));
  assert.match(broken[0], /privacy\.md has a Setext heading at line 4; use a # heading/);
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
    const text = readInside(repoRoot, join(repoRoot, path));
    assert.deepEqual(setextHeadings(text), [], `${path} has a Setext heading`);
    const count = headingSlugs(text).filter(item => item === anchor).length;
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