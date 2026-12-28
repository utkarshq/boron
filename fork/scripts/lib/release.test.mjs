import assert from 'node:assert/strict';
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
