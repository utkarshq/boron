import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {loadBrand, readJson, renderNoticeSections} from '../brand/overlay.js';
import {bundleExpectations, checkBundle} from './lib/bundle.mjs';
import {forkDir, repoRoot} from './lib/paths.mjs';

const bundlePath = process.argv[2];
if (!bundlePath || process.argv.length !== 3) {
  console.error('usage: node fork/scripts/check-bundle.mjs <bundle file>');
  process.exit(2);
}

const brand = loadBrand(forkDir);
const expectations = bundleExpectations({
  brand,
  strings: readJson(join(forkDir, 'brand', 'strings.json')),
  code: readJson(join(forkDir, 'brand', 'code.json')),
  noticeSections: renderNoticeSections(repoRoot, brand),
  licenses: {
    mit: readFileSync(join(repoRoot, 'LICENSE'), 'utf8'),
    apache: readFileSync(join(forkDir, 'licenses', 'apache-2.0.txt'), 'utf8'),
  },
});
const failures = checkBundle(readFileSync(bundlePath, 'utf8'), expectations);

console.log(
  `Bundle guard: ${expectations.required.length} required and ${expectations.forbidden.length} forbidden strings checked in ${bundlePath}.`,
);
if (failures.length > 0) {
  for (const failure of failures) {
    console.error(`::error::${failure}`);
  }
  process.exit(1);
}
console.log('Bundle guard passed.');
