import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {test} from 'node:test';
import {forkDir, repoRoot} from './paths.mjs';
import {computeVersion, parseVersionProperties} from './version.mjs';

const good = {upstreamVersionName: '1.25.1', upstreamVersionCode: '163', forkRevision: '1'};

test('parseVersionProperties reads keys and skips comments and blank lines', () => {
  const text = '# note\n\nupstreamVersionName=1.25.1\r\nupstreamVersionCode = 163\nforkRevision=1\n';
  assert.deepEqual(parseVersionProperties(text), good);
  assert.throws(() => parseVersionProperties('nonsense'), /malformed line/);
});

test('computeVersion derives versionCode and versionName', () => {
  assert.deepEqual(computeVersion(good), {
    upstreamVersionName: '1.25.1',
    upstreamVersionCode: 163,
    forkRevision: 1,
    versionCode: 16301,
    versionName: '1.25.1-fork.1',
  });
  assert.equal(computeVersion({...good, upstreamVersionCode: '170', forkRevision: '12'}).versionCode, 17012);
});

test('computeVersion rejects bad inputs', () => {
  assert.throws(() => computeVersion({...good, forkRevision: '0'}), /forkRevision/);
  assert.throws(() => computeVersion({...good, forkRevision: '100'}), /forkRevision/);
  assert.throws(() => computeVersion({...good, forkRevision: '1.5'}), /forkRevision/);
  assert.throws(() => computeVersion({...good, upstreamVersionCode: 'x'}), /upstreamVersionCode/);
  assert.throws(() => computeVersion({...good, upstreamVersionName: '1.25'}), /upstreamVersionName/);
});

test("fork/version.properties matches upstream's android/app/build.gradle", () => {
  const version = computeVersion(parseVersionProperties(readFileSync(join(forkDir, 'version.properties'), 'utf8')));
  const gradle = readFileSync(join(repoRoot, 'android', 'app', 'build.gradle'), 'utf8');
  assert.equal(version.upstreamVersionCode, Number(/^\s*versionCode (\d+)\s*$/m.exec(gradle)[1]));
  assert.equal(version.upstreamVersionName, /^\s*versionName "([^"]+)"\s*$/m.exec(gradle)[1]);
});
