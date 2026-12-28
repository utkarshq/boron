import assert from 'node:assert/strict';
import {existsSync, readFileSync} from 'node:fs';
import {createRequire} from 'node:module';
import {join} from 'node:path';
import {test} from 'node:test';
import {forkDir, repoRoot} from './scripts/lib/paths.mjs';

const require = createRequire(join(forkDir, 'metro.test.mjs'));
const withFork = require('./metro.js');
const svgTransformer = require.resolve('react-native-svg-transformer/react-native');
const {displayName} = JSON.parse(readFileSync(join(forkDir, 'brand', 'brand.json'), 'utf8'));
const baseConfig = () => ({resolver: {sourceExts: ['ts']}, transformer: {babelTransformerPath: svgTransformer}});
const generatedEn = join(forkDir, 'generated', 'src', 'locales', 'en.json');

test('withFork refuses an unexpected upstream transformer', () => {
  assert.throws(
    () => withFork({resolver: {}, transformer: {babelTransformerPath: '/elsewhere.js'}}),
    /babelTransformerPath/,
  );
});

test('withFork writes the overlays and installs the fork transformer', () => {
  const config = withFork(baseConfig());
  assert.equal(config.transformer.babelTransformerPath, require.resolve('./metro-transformer.js'));
  assert.deepEqual(config.resolver.sourceExts, ['ts']);
  assert.ok(existsSync(generatedEn));
  assert.ok(readFileSync(generatedEn, 'utf8').includes(`Welcome to ${displayName}`));
});

test('the resolver swaps overlaid files and passes everything else through', () => {
  const config = withFork(baseConfig());
  const enPath = join(repoRoot, 'src', 'locales', 'en.json');
  const appPath = join(repoRoot, 'App.tsx');
  const context = {
    resolveRequest: (_context, name) => ({type: 'sourceFile', filePath: name === './en.json' ? enPath : appPath}),
  };
  assert.equal(config.resolver.resolveRequest(context, './en.json', 'android').filePath, generatedEn);
  assert.equal(config.resolver.resolveRequest(context, './App', 'android').filePath, appPath);
  const empty = {resolveRequest: () => ({type: 'empty'})};
  assert.deepEqual(config.resolver.resolveRequest(empty, 'x', 'android'), {type: 'empty'});
});

test('the resolver chains an upstream resolveRequest', () => {
  const calls = [];
  const upstream = (_context, name) => {
    calls.push(name);
    return {type: 'empty'};
  };
  const config = withFork({...baseConfig(), resolver: {resolveRequest: upstream}});
  config.resolver.resolveRequest({}, 'module-name', 'android');
  assert.deepEqual(calls, ['module-name']);
});
