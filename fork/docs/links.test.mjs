import assert from 'node:assert/strict';
import {existsSync, readdirSync, readFileSync} from 'node:fs';
import {dirname, join, relative, resolve} from 'node:path';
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

function headings(file) {
  return new Set(
    readFileSync(file, 'utf8')
      .split(/\r?\n/)
      .filter(line => /^#{1,6} /.test(line))
      .map(line => slug(line.replace(/^#+ /, ''))),
  );
}

const files = [join(repoRoot, '.github', 'README.md'), ...markdownFiles(forkDir)];

test('slug follows GitHub heading anchors', () => {
  assert.equal(slug('Galaxy Tab S9+: Loyal 6GB (owner)'), 'galaxy-tab-s9-loyal-6gb-owner');
  assert.equal(slug('Upstream services in fork builds'), 'upstream-services-in-fork-builds');
});

test('relative links in the fork docs point at existing files and headings', () => {
  const broken = [];
  for (const file of files) {
    const text = readFileSync(file, 'utf8').replace(/^```[\s\S]*?^```/gm, '');
    for (const match of text.matchAll(/\]\(([^)\s]+)\)/g)) {
      const target = match[1];
      if (/^[a-z][a-z0-9+.-]*:/i.test(target)) {
        continue;
      }
      const [path, anchor] = target.split('#');
      const resolved = path === '' ? file : resolve(dirname(file), decodeURI(path));
      if (!existsSync(resolved)) {
        broken.push(`${relative(repoRoot, file)}: ${target} does not exist`);
      } else if (anchor && resolved.endsWith('.md') && !headings(resolved).has(anchor)) {
        broken.push(`${relative(repoRoot, file)}: ${target} names no heading`);
      }
    }
  }
  assert.deepEqual(broken, []);
});

test('the doc anchors that scripts and workflows print exist', () => {
  const references = [
    REFRESH_DOC,
    'fork/docs/maintaining.md#release',
    'fork/docs/maintaining.md#sync-with-upstream',
    'fork/docs/maintaining.md#upstream-services-in-fork-builds',
  ];
  for (const reference of references) {
    const [path, anchor] = reference.split('#');
    assert.ok(headings(join(repoRoot, path)).has(anchor), reference);
  }
});
