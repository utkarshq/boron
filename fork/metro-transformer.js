'use strict';

const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const {applyCodeOverlay, loadBrand, readJson} = require('./brand/overlay');

const repoRoot = path.resolve(__dirname, '..');
const upstreamPath = require.resolve(
  'react-native-svg-transformer/react-native',
);
const upstream = require(upstreamPath);
const brand = loadBrand(__dirname);
const code = readJson(path.join(__dirname, 'brand', 'code.json'));
const overlaidFiles = new Set(code.replace.map(entry => entry.file));
const cacheInputs = [
  path.join(__dirname, 'brand', 'overlay.js'),
  path.join(__dirname, 'metro-transformer.js'),
  path.join(__dirname, 'brand', 'code.json'),
  path.join(__dirname, 'brand', 'brand.json'),
  upstreamPath,
];

function toRepoPath(filename, projectRoot) {
  const absolute = path.isAbsolute(filename)
    ? filename
    : path.join(projectRoot || repoRoot, filename);
  return path.relative(repoRoot, absolute).split(path.sep).join('/');
}

function transform(args) {
  const projectRoot = args.options && args.options.projectRoot;
  const file = toRepoPath(args.filename, projectRoot);
  if (!overlaidFiles.has(file)) {
    return upstream.transform(args);
  }
  const src = applyCodeOverlay(file, args.src, code, brand);
  return upstream.transform({...args, src});
}

function getCacheKey() {
  const hash = crypto.createHash('sha256');
  for (const file of cacheInputs) {
    hash.update(fs.readFileSync(file));
  }
  if (typeof upstream.getCacheKey === 'function') {
    hash.update(String(upstream.getCacheKey()));
  }
  return hash.digest('hex');
}

module.exports = {getCacheKey, transform};
