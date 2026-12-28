import assert from 'node:assert/strict';
import {existsSync, readdirSync, readFileSync} from 'node:fs';
import {join} from 'node:path';
import {test} from 'node:test';
import {MARKER, parsePatchFileName, patchFailureMessage, patchTargets} from './patches.mjs';
import {forkDir, repoRoot} from './paths.mjs';

const patchNames = readdirSync(join(forkDir, 'patches')).filter(name => name.endsWith('.patch'));
const llamaPatch = patchNames.find(name => name.startsWith('llama.rn+'));

test('parsePatchFileName reads package and version', () => {
  assert.deepEqual(parsePatchFileName('llama.rn+0.13.0-rc.11.patch'), {
    fileName: 'llama.rn+0.13.0-rc.11.patch',
    name: 'llama.rn',
    version: '0.13.0-rc.11',
  });
  assert.equal(parsePatchFileName('@scope+pkg+1.2.3.patch').name, '@scope/pkg');
  assert.throws(() => parsePatchFileName('notes.txt'), /<package>\+<version>\.patch/);
});

test('patchFailureMessage names the patch, both versions, and the refresh procedure', () => {
  const message = patchFailureMessage([
    {fileName: 'llama.rn+0.13.0-rc.11.patch', name: 'llama.rn', version: '0.13.0-rc.11', installed: '0.13.1'},
  ]);
  assert.match(message, /llama\.rn\+0\.13\.0-rc\.11\.patch targets llama\.rn 0\.13\.0-rc\.11; installed: 0\.13\.1/);
  assert.match(message, /fork\/docs\/maintaining\.md#refresh-the-fork-patch/);
});

test('every file in fork/patches is a correctly named patch', () => {
  assert.deepEqual(readdirSync(join(forkDir, 'patches')), patchNames);
  for (const name of patchNames) {
    assert.doesNotThrow(() => parsePatchFileName(name));
  }
});

test('the llama.rn patch is LF-only, carries the marker, and touches the four Loyal files', () => {
  const text = readFileSync(join(forkDir, 'patches', llamaPatch), 'latin1');
  assert.ok(!text.includes('\r'));
  assert.ok(text.includes(MARKER));
  assert.deepEqual(patchTargets(text), [
    'node_modules/llama.rn/vendor/llama.cpp/src/llama-context.cpp',
    'node_modules/llama.rn/vendor/llama.cpp/src/llama-graph.cpp',
    'node_modules/llama.rn/vendor/llama.cpp/src/llama-model.cpp',
    'node_modules/llama.rn/vendor/llama.cpp/src/llama-model.h',
  ]);
});

test("fork patches never touch files that upstream's patch for the same version changes", () => {
  for (const name of patchNames) {
    const upstreamFile = join(repoRoot, 'patches', name);
    if (!existsSync(upstreamFile)) {
      continue;
    }
    const upstream = new Set(patchTargets(readFileSync(upstreamFile, 'latin1')));
    const overlap = patchTargets(readFileSync(join(forkDir, 'patches', name), 'latin1')).filter(file => upstream.has(file));
    assert.deepEqual(overlap, [], `${name} overlaps upstream's patch`);
  }
});
