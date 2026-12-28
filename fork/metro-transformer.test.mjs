import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {join} from 'node:path';
import {test} from 'node:test';
import {forkDir, repoRoot} from './scripts/lib/paths.mjs';

const require = createRequire(join(forkDir, 'metro-transformer.test.mjs'));
const upstreamPath = require.resolve('react-native-svg-transformer/react-native');
const calls = [];
require.cache[upstreamPath] = {
  id: upstreamPath,
  filename: upstreamPath,
  loaded: true,
  exports: {
    transform: args => {
      calls.push(args);
      return {ast: null};
    },
  },
};
const transformer = require('./metro-transformer.js');
const {displayName} = JSON.parse(readFileSync(join(forkDir, 'brand', 'brand.json'), 'utf8'));
const options = {projectRoot: repoRoot};

test('applies the code overlay to listed files only', () => {
  transformer.transform({filename: 'src/utils/exportUtils.ts', src: "x({message: 'PocketPal AI Chat Export'});", options, plugins: []});
  assert.equal(calls.at(-1).src, `x({message: '${displayName} Chat Export'});`);
  assert.deepEqual(calls.at(-1).plugins, []);
  transformer.transform({filename: 'src/other.ts', src: "'PocketPal AI Chat Export'", options});
  assert.equal(calls.at(-1).src, "'PocketPal AI Chat Export'");
});

test('accepts absolute file names', () => {
  const filename = join(repoRoot, 'src', 'utils', 'exportUtils.ts');
  transformer.transform({filename, src: "'PocketPal AI Chat Export'", options});
  assert.equal(calls.at(-1).src, `'${displayName} Chat Export'`);
});

test('fails loudly when an overlaid literal changed upstream', () => {
  assert.throws(
    () => transformer.transform({filename: 'src/utils/exportUtils.ts', src: 'nothing', options}),
    /expected 1 occurrence/,
  );
});

test('getCacheKey is a stable SHA-256 hex digest', () => {
  const key = transformer.getCacheKey();
  assert.match(key, /^[0-9a-f]{64}$/);
  assert.equal(transformer.getCacheKey(), key);
});
