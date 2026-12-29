import assert from 'node:assert/strict';
import * as release from './release.mjs';
import {execFileSync} from 'node:child_process';
import {mkdtempSync, rmSync, mkdirSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {test} from 'node:test';
import {forkDir} from './paths.mjs';
import {checkReleaseRules, extractChangelogSection, releaseNotes} from './release.mjs';
import {computeVersion, parseVersionProperties} from './version.mjs';

const version = {
  upstreamVersionName: '1.25.1',
  upstreamVersionCode: 163,
  forkRevision: 2,
  versionCode: 16302,
  versionName: '1.25.1-fork.2',
};
const cert = 'ab'.repeat(32);

function scratch(fn) {
  const dir = mkdtempSync(join(tmpdir(), 'phoneagent-release-'));
  const git = (...args) => execFileSync('git', args, {cwd: dir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe']}).trim();
  try { git('init'); return fn(dir, git); } finally { rmSync(dir, {recursive: true, force: true}); }
}
function commit(git) {
  git('add', '.');
  git('-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', '-c', 'commit.gpgsign=false', 'commit', '-m', 'test');
}
test('readmeFingerprint returns the one published fingerprint', () => {
  assert.equal(release.readmeFingerprint('\x60' + cert.toUpperCase() + '\x60 and \x60' + cert + '\x60'), cert);
});
test('readmeFingerprint rejects a README with no fingerprint or with two different ones', () => {
  assert.throws(() => release.readmeFingerprint('none'), /publishes no certificate fingerprint/);
  assert.throws(() => release.readmeFingerprint('\x60' + cert + '\x60 \x60' + 'cd'.repeat(32) + '\x60'), /publishes more than one certificate fingerprint/);
});
test('the committed README publishes exactly one fingerprint', () => {
  assert.match(release.readmeFingerprint(readFileSync(join(forkDir, '../.github/README.md'), 'utf8')), /^[0-9a-f]{64}$/);
});
test('checkCertificateContinuity passes when the README, the variable, and earlier releases agree', () => {
  assert.deepEqual(release.checkCertificateContinuity({current: cert, certSha256: cert, published: [{tag: 'v1', fingerprint: cert}]}), []);
});
test('checkCertificateContinuity reports a variable that differs from the README', () => {
  const other = 'cd'.repeat(32);
  assert.deepEqual(release.checkCertificateContinuity({current: cert, certSha256: other, published: []}), ['RELEASE_CERT_SHA256 (' + other + ') differs from the fingerprint in .github/README.md (' + cert + ')']);
});
test('checkCertificateContinuity reports an earlier release with another fingerprint', () => {
  const other = 'cd'.repeat(32);
  assert.deepEqual(release.checkCertificateContinuity({current: cert, published: [{tag: 'v1', fingerprint: other}]}), ['The fingerprint in .github/README.md (' + cert + ') differs from ' + other + ' at the published release v1']);
});
test('a tag named origin/app does not replace refs/remotes/origin/app in the first-parent check', () => scratch((dir, git) => {
  writeFileSync(join(dir, 'x'), 'one'); commit(git); const first = git('rev-parse', 'HEAD');
  git('tag', 'origin/app'); writeFileSync(join(dir, 'x'), 'two'); commit(git); const second = git('rev-parse', 'HEAD');
  git('update-ref', 'refs/remotes/origin/app', second);
  assert.equal(release.isFirstParent(dir, second, 'refs/remotes/origin/app'), true);
  assert.equal(release.isFirstParent(dir, second, 'refs/tags/origin/app'), false);
  assert.equal(release.isFirstParent(dir, first, 'refs/remotes/origin/app'), true);
}));
test('the release guard defaults to refs/remotes/origin/app and the workflow passes it', () => {
  assert.match(readFileSync(join(forkDir, 'scripts/check-release.mjs'), 'utf8'), /appRef: 'refs\/remotes\/origin\/app'/);
  assert.ok(readFileSync(join(forkDir, '../.github/workflows/fork-apk.yml'), 'utf8').includes('--app-ref refs/remotes/origin/app'));
});
test('published release facts come from the version file and the README at each tag', () => scratch((dir, git) => {
  mkdirSync(join(dir, 'fork')); mkdirSync(join(dir, '.github'));
  writeFileSync(join(dir, 'fork/version.properties'), 'upstreamVersionName=1.25.1\nupstreamVersionCode=163\nforkRevision=1\n');
  writeFileSync(join(dir, '.github/README.md'), '\x60' + cert + '\x60'); commit(git); git('tag', 'v1');
  assert.deepEqual(release.publishedReleaseFacts(dir, ['v1']), [{tag: 'v1', versionCode: 16301, fingerprint: cert}]);
}));
test('extractChangelogSection ignores headings inside code fences', () => {
  const text = '# Changelog\n\n## 1.0\n\n- Before\n\n```md\n## 2.0\n```\n\n~~~md\n## 1.0\n~~~\n\n- After\n\n## 2.0\n- Next';
  assert.equal(extractChangelogSection(text, '1.0'), '- Before\n\n```md\n## 2.0\n```\n\n~~~md\n## 1.0\n~~~\n\n- After');
});
test('extractChangelogSection trims a line the same way for the start and the end of a section', () => {
  assert.equal(extractChangelogSection('  ## 1.0\n- One\n  ## 2.0\n- Two', '1.0'), '- One');
});
test('the release guard accepts a displayName only if loadBrand accepts it', () => {
  assert.equal(release.validateDisplayName('PhoneAgent 1._:/-'), 'PhoneAgent 1._:/-');
  assert.throws(() => release.validateDisplayName('bad\nname'), /fork\/brand\/brand.json: displayName must use only letters, digits, spaces, and \. _ : \/ -/);
});

const CHANGELOG = [
  '# Changelog',
  '',
  'Intro.',
  '',
  '## 1.25.1-fork.2',
  '',
  '- Second.',
  '',
  '### Notes',
  '',
  '- Detail.',
  '',
  '## 1.25.1-fork.1',
  '',
  '- First.',
  '',
].join('\n');

test('extractChangelogSection returns the body up to the next version heading', () => {
  assert.equal(extractChangelogSection(CHANGELOG, '1.25.1-fork.2'), '- Second.\n\n### Notes\n\n- Detail.');
  assert.equal(extractChangelogSection(CHANGELOG, '1.25.1-fork.1'), '- First.');
});

test('extractChangelogSection rejects a missing or empty section', () => {
  assert.throws(() => extractChangelogSection(CHANGELOG, '1.25.1-fork.3'), /no "## 1\.25\.1-fork\.3" section/);
  assert.throws(() => extractChangelogSection('## 1.0.0-fork.1\n\n## 0.9.0-fork.1\n- x\n', '1.0.0-fork.1'), /is empty/);
});

test('extractChangelogSection rejects a version with two sections', () => {
  const twice = '## 1.0.0-fork.1\n\n- From the sync.\n\n## 1.0.0-fork.1\n\n- From the release.\n';
  assert.throws(() => extractChangelogSection(twice, '1.0.0-fork.1'), /has 2 "## 1\.0\.0-fork\.1" sections/);
});

test('the committed changelog has a section for the current version', () => {
  const current = computeVersion(parseVersionProperties(readFileSync(join(forkDir, 'version.properties'), 'utf8')));
  const section = extractChangelogSection(readFileSync(join(forkDir, 'CHANGELOG.md'), 'utf8'), current.versionName);
  assert.ok(section.length > 0);
});

test('checkReleaseRules passes a valid release', () => {
  const published = [{tag: 'v1.25.1-fork.1', versionCode: 16301}];
  assert.deepEqual(checkReleaseRules({tag: 'v1.25.1-fork.2', version, onFirstParent: true, published}), []);
});

test('checkReleaseRules reports a tag mismatch and a commit off the app branch', () => {
  const failures = checkReleaseRules({tag: 'v1.25.1-fork.3', version, onFirstParent: false, published: []});
  assert.deepEqual(failures, [
    'The tag v1.25.1-fork.3 does not match fork/version.properties, which gives v1.25.1-fork.2',
    'The commit to release is not on the first-parent history of the app branch; tag a merge commit of app',
  ]);
});

test('checkReleaseRules ignores the release of the same tag and compares every other one', () => {
  const published = [
    {tag: 'v1.25.1-fork.2', versionCode: 16302},
    {tag: 'v1.26.0-fork.1', versionCode: 16401},
  ];
  assert.deepEqual(checkReleaseRules({tag: 'v1.25.1-fork.2', version, onFirstParent: true, published}), [
    'versionCode 16302 is not greater than 16401 of the published release v1.26.0-fork.1',
  ]);
});

test('with two tags outstanding, the one that publishes second must have the higher versionCode', () => {
  const third = {...version, forkRevision: 3, versionCode: 16303, versionName: '1.25.1-fork.3'};
  const before = [{tag: 'v1.25.1-fork.1', versionCode: 16301}];
  assert.deepEqual(checkReleaseRules({tag: 'v1.25.1-fork.2', version, onFirstParent: true, published: before}), []);
  assert.deepEqual(checkReleaseRules({tag: 'v1.25.1-fork.3', version: third, onFirstParent: true, published: before}), []);
  const afterThird = [...before, {tag: 'v1.25.1-fork.3', versionCode: 16303}];
  assert.deepEqual(checkReleaseRules({tag: 'v1.25.1-fork.2', version, onFirstParent: true, published: afterThird}), [
    'versionCode 16302 is not greater than 16303 of the published release v1.25.1-fork.3',
  ]);
});

test('releaseNotes appends the standard footer', () => {
  const notes = releaseNotes({section: '- Second.', version, certSha256: cert, displayName: 'PhoneAgent'});
  assert.ok(notes.startsWith('- Second.\n\n---\n'));
  assert.match(notes, /Unofficial build: PhoneAgent is a fork of \[PocketPal AI\]/);
  assert.match(notes, /- Upstream base: PocketPal AI 1\.25\.1/);
  assert.match(notes, /- versionCode: 16302/);
  assert.ok(notes.includes(`- Signing certificate SHA-256: \`${cert}\``));
  assert.ok(notes.endsWith('\n'));
});

test('releaseNotes rejects a malformed certificate fingerprint', () => {
  for (const certSha256 of ['', 'AB'.repeat(32), 'ab:cd', undefined]) {
    assert.throws(() => releaseNotes({section: '- x', version, certSha256, displayName: 'PhoneAgent'}), /64 lowercase hex/);
  }
});
