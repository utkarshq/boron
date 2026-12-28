import {spawnSync} from 'node:child_process';
import {existsSync, readdirSync, readFileSync} from 'node:fs';
import {join} from 'node:path';
import {MARKER, MARKER_FILE, parsePatchFileName, patchFailureMessage} from './lib/patches.mjs';
import {forkDir, repoRoot} from './lib/paths.mjs';

function installedVersion(name) {
  const manifest = join(repoRoot, 'node_modules', ...name.split('/'), 'package.json');
  return existsSync(manifest) ? JSON.parse(readFileSync(manifest, 'utf8')).version : 'not installed';
}

const patches = readdirSync(join(forkDir, 'patches'))
  .filter(name => name.endsWith('.patch'))
  .sort()
  .map(name => {
    const patch = parsePatchFileName(name);
    return {...patch, installed: installedVersion(patch.name)};
  });

if (patches.some(patch => patch.installed !== patch.version)) {
  console.error('fork postinstall: a fork patch was made for a different version than the installed package.');
  console.error(patchFailureMessage(patches));
  process.exit(1);
}

const result = spawnSync(
  process.execPath,
  [join(repoRoot, 'node_modules', 'patch-package', 'index.js'), '--patch-dir', 'fork/patches', '--error-on-fail'],
  {cwd: repoRoot, stdio: 'inherit'},
);
if (result.status !== 0) {
  if (result.error) {
    console.error(`fork postinstall: could not run patch-package: ${result.error.message}`);
  }
  console.error(patchFailureMessage(patches));
  process.exit(result.status ?? 1);
}

const markerPath = join(repoRoot, MARKER_FILE);
if (!existsSync(markerPath) || !readFileSync(markerPath, 'utf8').includes(MARKER)) {
  console.error(`fork postinstall: ${MARKER_FILE} lacks the "${MARKER}" marker after patching.`);
  console.error(patchFailureMessage(patches));
  process.exit(1);
}
console.log(`fork postinstall: ${patches.length} fork patch(es) applied; the ${MARKER} marker is present.`);
