'use strict';

const fs = require('fs');
const path = require('path');

const BRAND_PATTERN = /pocket\s*pal/i;
const RENAME_PATTERN = /pocket\s*pal(?:\s+ai\b)?/gi;
const TEMPLATE_KEYS = ['displayName', 'repoUrl', 'privacyUrl', 'termsUrl'];
const SAFE_VALUE = /^[A-Za-z0-9 ._:/-]+$/;
const NOTICES_FILE = 'src/assets/licenses/phononThirdPartyNotices.json';

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}

function isObject(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function loadBrand(forkDir) {
  const brand = readJson(path.join(forkDir, 'brand', 'brand.json'));
  for (const key of TEMPLATE_KEYS) {
    if (typeof brand[key] !== 'string' || !SAFE_VALUE.test(brand[key])) {
      throw new Error(
        `fork/brand/brand.json: ${key} must use only letters, digits, spaces, and . _ : / -`,
      );
    }
  }
  return brand;
}

function render(template, brand) {
  return template.replace(/\{\{(\w+)\}\}/g, (match, key) => {
    if (!TEMPLATE_KEYS.includes(key)) {
      throw new Error(`Unknown template variable ${match}`);
    }
    return brand[key];
  });
}

function getPath(data, key) {
  let node = data;
  for (const part of key.split('.')) {
    if (!isObject(node)) {
      return undefined;
    }
    node = node[part];
  }
  return node;
}

function setPath(data, key, value) {
  const parts = key.split('.');
  const last = parts.pop();
  let node = data;
  for (const part of parts) {
    if (!isObject(node[part])) {
      node[part] = {};
    }
    node = node[part];
  }
  node[last] = value;
}

function deletePath(data, key) {
  const parts = key.split('.');
  const last = parts.pop();
  const parent = parts.length > 0 ? getPath(data, parts.join('.')) : data;
  if (isObject(parent)) {
    delete parent[last];
  }
}

function renameValue(value, displayName) {
  if (typeof value === 'string') {
    return value.replace(RENAME_PATTERN, displayName);
  }
  if (Array.isArray(value)) {
    return value.map(item => renameValue(item, displayName));
  }
  return value;
}

function overlayLocale(locale, data, strings, brand) {
  const result = JSON.parse(JSON.stringify(data));
  for (const [key, entry] of Object.entries(strings.rename)) {
    const value = getPath(result, key);
    if (value === undefined) {
      continue;
    }
    if ((entry.dropLocales || []).includes(locale)) {
      deletePath(result, key);
    } else {
      setPath(result, key, renameValue(value, brand.displayName));
    }
  }
  for (const [key, entry] of Object.entries(strings.rewrite)) {
    if (locale === 'en') {
      setPath(result, key, render(entry.text, brand));
    } else {
      deletePath(result, key);
    }
  }
  return result;
}

function overlayNotices(notices, sections) {
  return [...sections, ...notices];
}

function renderNotice(template, repoRoot, brand) {
  return render(template, brand)
    .replace(/\{\{include:([^}]+)\}\}/g, (match, includePath) => {
      const file = path.resolve(repoRoot, includePath);
      const fromRoot = path.relative(repoRoot, file);
      if (fromRoot.startsWith('..') || path.isAbsolute(fromRoot)) {
        throw new Error(`${match} points outside the repository`);
      }
      return fs.readFileSync(file, 'utf8').trimEnd();
    })
    .trimEnd();
}

function renderNoticeSections(repoRoot, brand) {
  const directory = path.join(repoRoot, 'fork', 'licenses');
  return fs
    .readdirSync(directory)
    .filter(name => name.endsWith('.md'))
    .sort()
    .map(name =>
      renderNotice(
        fs.readFileSync(path.join(directory, name), 'utf8'),
        repoRoot,
        brand,
      ),
    );
}

function countOccurrences(text, literal) {
  if (typeof literal !== 'string' || literal === '') {
    throw new Error(
      'countOccurrences: empty literal; check fork/brand/code.json',
    );
  }
  let count = 0;
  let index = text.indexOf(literal);
  while (index !== -1) {
    count += 1;
    index = text.indexOf(literal, index + literal.length);
  }
  return count;
}

function applyCodeOverlay(file, source, code, brand) {
  let result = source;
  for (const entry of code.replace) {
    if (entry.file !== file) {
      continue;
    }
    const found = countOccurrences(result, entry.from);
    if (found !== entry.count) {
      throw new Error(
        `fork/brand/code.json: expected ${entry.count} occurrence(s) of ${JSON.stringify(entry.from)} in ${file}, found ${found}`,
      );
    }
    result = result.split(entry.from).join(render(entry.to, brand));
  }
  return result;
}

function buildOverlayFiles(repoRoot) {
  const forkDir = path.join(repoRoot, 'fork');
  const brand = loadBrand(forkDir);
  const strings = readJson(path.join(forkDir, 'brand', 'strings.json'));
  const files = new Map();
  const localesDir = path.join(repoRoot, 'src', 'locales');
  const localeFiles = fs
    .readdirSync(localesDir)
    .filter(name => name.endsWith('.json'))
    .sort();
  for (const name of localeFiles) {
    const locale = path.basename(name, '.json');
    const data = readJson(path.join(localesDir, name));
    const result = overlayLocale(locale, data, strings, brand);
    files.set(`src/locales/${name}`, `${JSON.stringify(result, null, 2)}\n`);
  }
  const notices = readJson(path.join(repoRoot, NOTICES_FILE));
  const sections = renderNoticeSections(repoRoot, brand);
  files.set(
    NOTICES_FILE,
    `${JSON.stringify(overlayNotices(notices, sections), null, 2)}\n`,
  );
  return files;
}

module.exports = {
  BRAND_PATTERN,
  NOTICES_FILE,
  applyCodeOverlay,
  buildOverlayFiles,
  countOccurrences,
  getPath,
  loadBrand,
  overlayLocale,
  overlayNotices,
  readJson,
  render,
  renderNoticeSections,
};
