import {appendFileSync, readFileSync} from 'node:fs';
import {join} from 'node:path';
import {forkDir} from './lib/paths.mjs';
import {computeVersion, parseVersionProperties} from './lib/version.mjs';

const version = computeVersion(parseVersionProperties(readFileSync(join(forkDir, 'version.properties'), 'utf8')));
const lines = [
  `version-name=${version.versionName}`,
  `version-code=${version.versionCode}`,
  `upstream-version-name=${version.upstreamVersionName}`,
];
console.log(lines.join('\n'));
if (process.argv.includes('--github-output')) {
  if (!process.env.GITHUB_OUTPUT) {
    console.error('--github-output needs the GITHUB_OUTPUT environment variable');
    process.exit(2);
  }
  appendFileSync(process.env.GITHUB_OUTPUT, `${lines.join('\n')}\n`);
}
