import {spawnSync} from 'node:child_process';
import {readdirSync} from 'node:fs';
import {join, relative, sep} from 'node:path';
import {forkDir, repoRoot} from './lib/paths.mjs';

const SKIPPED_DIRECTORIES = new Set(['generated', 'node_modules']);

function findTests(directory) {
  const found = [];
  for (const entry of readdirSync(directory, {withFileTypes: true})) {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) {
      if (!SKIPPED_DIRECTORIES.has(entry.name)) {
        found.push(...findTests(path));
      }
    } else if (entry.name.endsWith('.test.mjs')) {
      found.push(relative(repoRoot, path).split(sep).join('/'));
    }
  }
  return found;
}

const files = findTests(forkDir).sort();
if (files.length === 0) {
  console.error('fork/scripts/test.mjs: found no fork/**/*.test.mjs files');
  process.exit(1);
}
console.log(`Running ${files.length} fork test file(s):\n  ${files.join('\n  ')}`);
const result = spawnSync(process.execPath, ['--test', ...files], {
  cwd: repoRoot,
  stdio: 'inherit',
});
process.exit(result.status ?? 1);
