import {existsSync, readdirSync, readFileSync} from 'node:fs';
import {join, relative, sep} from 'node:path';
import {buildOverlayFiles, loadBrand, readJson} from '../brand/overlay.js';
import {
  checkAndroidLabel,
  checkCode,
  checkOverlay,
  checkSourceMentions,
  checkStrings,
  isScannedSource,
} from './lib/brand-check.mjs';
import {forkDir, repoRoot} from './lib/paths.mjs';

function listFiles(directory) {
  return readdirSync(directory, {withFileTypes: true}).flatMap(entry => {
    const path = join(directory, entry.name);
    return entry.isDirectory() ? listFiles(path) : [path];
  });
}

function readSource(file) {
  const path = join(repoRoot, file);
  return existsSync(path) ? readFileSync(path, 'utf8') : null;
}

const brand = loadBrand(forkDir);
const strings = readJson(join(forkDir, 'brand', 'strings.json'));
const code = readJson(join(forkDir, 'brand', 'code.json'));
const localesDir = join(repoRoot, 'src', 'locales');
const locales = new Map(
  readdirSync(localesDir)
    .filter(name => name.endsWith('.json'))
    .sort()
    .map(name => [name.slice(0, -'.json'.length), readJson(join(localesDir, name))]),
);
const sources = listFiles(join(repoRoot, 'src'))
  .map(path => relative(repoRoot, path).split(sep).join('/'))
  .filter(isScannedSource)
  .map(file => ({file, text: readSource(file)}));

const failures = [
  ...checkStrings({strings, locales}),
  ...checkOverlay({strings, locales, brand}),
  ...checkCode({code, readSource}),
  ...checkSourceMentions({code, sources}),
  ...checkAndroidLabel({stringsXml: readSource('fork/android/res/values/strings.xml'), brand}),
];
try {
  buildOverlayFiles(repoRoot);
} catch (error) {
  failures.push(`Building the overlays failed: ${error.message}`);
}

console.log(
  `Brand guard: ${locales.size} locale files, ${sources.length} source files, ` +
    `${Object.keys(strings.rename).length} rename, ${Object.keys(strings.rewrite).length} rewrite, ` +
    `${Object.keys(strings.keep).length} keep, ${code.replace.length} code replacements, ${code.keep.length} code keeps.`,
);
if (failures.length > 0) {
  for (const failure of failures) {
    console.error(`::error::${failure}`);
  }
  process.exit(1);
}
console.log('Brand guard passed.');
