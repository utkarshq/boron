import assert from 'node:assert/strict';
import {test} from 'node:test';
import {decideApkScope, isSkippable} from './apk-scope.mjs';

const pr = changedPaths => ({eventName: 'pull_request', headRef: 'feature/PA-FND-999-x', changedPaths});

test('isSkippable follows the skip list in the spec', () => {
  const skippable = [
    'README.md', 'android/NOTES.md', 'docs/a/b.txt', 'fork/docs/x.json', 'fork/handoffs/active/a.md',
    'src/App.tsx', '__mocks__/x.js', 'jest/setup.ts', 'e2e/specs/a.ts', 'fork/brand/overlay.test.mjs',
    'fork/scripts/check-brand.mjs', 'fork/scripts/test.mjs', '.github/workflows/fork-checks.yml',
    '.github/workflows/fork-upstream-watch.yml',
  ];
  const relevant = [
    'android/app/build.gradle', 'fork/android/app.gradle', 'fork/brand/strings.json', 'fork/scripts/lib/brand-check.mjs',
    'fork/scripts/verify-apk.sh', '.github/workflows/fork-apk.yml', 'package.json', 'fork/scripts/check-x/y.mjs',
  ];
  for (const path of skippable) {
    assert.equal(isSkippable(path), true, path);
  }
  for (const path of relevant) {
    assert.equal(isSkippable(path), false, path);
  }
});

test('non-pull-request events always build', () => {
  assert.equal(decideApkScope({eventName: 'push'}).build, true);
  assert.equal(decideApkScope({eventName: 'workflow_dispatch'}).build, true);
});

test('sync branches always build', () => {
  assert.equal(decideApkScope({...pr(['README.md']), headRef: 'sync/1.26.0'}).build, true);
});

test('codegen specs always build even though src/ is skippable', () => {
  const decision = decideApkScope(pr(['src/App.tsx', 'src/specs/NativeFoo.ts']));
  assert.equal(decision.build, true);
  assert.match(decision.reason, /src\/specs\/NativeFoo\.ts/);
});

test('pull requests that touch only skippable files skip the build', () => {
  assert.deepEqual(decideApkScope(pr(['fork/docs/a.md', 'src/App.tsx', 'fork/scripts/check-brand.mjs'])), {
    build: false,
    reason: 'all 3 changed files are on the skip list',
  });
});

test('one APK-relevant file makes a pull request build', () => {
  const decision = decideApkScope(pr(['src/App.tsx', 'fork/android/app.gradle']));
  assert.equal(decision.build, true);
  assert.match(decision.reason, /fork\/android\/app\.gradle/);
});

test('an empty pull request diff builds to be safe', () => {
  assert.equal(decideApkScope(pr([])).build, true);
});

test('a missing event name is an error', () => {
  assert.throws(() => decideApkScope({eventName: ''}), /eventName/);
});
