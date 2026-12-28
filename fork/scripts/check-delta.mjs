import {checkDelta, parseDelta} from './lib/delta.mjs';
import {git, splitNul} from './lib/git.mjs';

const args = process.argv.slice(2);
let baseRef = 'origin/main';
if (args.length > 0) {
  if (args.length !== 2 || args[0] !== '--base') {
    console.error('usage: node fork/scripts/check-delta.mjs [--base <ref>]');
    process.exit(2);
  }
  baseRef = args[1];
}

const mergeBase = git(['merge-base', baseRef, 'HEAD']).trim();
const changedPaths = splitNul(git(['diff', '--name-only', '--no-renames', '-z', mergeBase, 'HEAD']));
const workflowFiles = splitNul(git(['ls-tree', '-r', '--name-only', '-z', 'HEAD', '--', '.github/workflows']));
const delta = parseDelta(git(['show', 'HEAD:fork/DELTA.md']));
const failures = checkDelta({changedPaths, workflowFiles, delta});

console.log(
  `Delta guard: merge-base ${mergeBase.slice(0, 12)} with ${baseRef}; ${changedPaths.length} changed path(s); ` +
    `${delta.hooks.length} hook(s); ${delta.disabledWorkflows.length} disabled upstream workflow(s).`,
);
if (failures.length > 0) {
  for (const failure of failures) {
    console.error(`::error::${failure}`);
  }
  process.exit(1);
}
console.log('Delta guard passed.');
