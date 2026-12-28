import {appendFileSync} from 'node:fs';
import {decideApkScope} from './lib/apk-scope.mjs';
import {git, splitNul} from './lib/git.mjs';

const eventName = process.env.EVENT_NAME;
const headRef = process.env.HEAD_REF ?? '';
const changedPaths =
  eventName === 'pull_request'
    ? splitNul(git(['diff', '--name-only', '--no-renames', '-z', 'HEAD^1', 'HEAD']))
    : [];
const decision = decideApkScope({eventName, headRef, changedPaths});
console.log(`APK build needed: ${decision.build} (${decision.reason})`);
if (process.env.GITHUB_OUTPUT) {
  appendFileSync(process.env.GITHUB_OUTPUT, `build=${decision.build}\n`);
}
