import {execFileSync} from 'node:child_process';
import {appendFileSync, writeFileSync} from 'node:fs';
import {git} from './lib/git.mjs';
import {checkReleaseRules, extractChangelogSection, releaseNotes} from './lib/release.mjs';
import {computeVersion, parseVersionProperties} from './lib/version.mjs';

const USAGE =
  'usage: node fork/scripts/check-release.mjs --tag <tag> [--commit <ref>] [--app-ref <ref>] [--repo <owner/name>] ' +
  '[--cert-sha256 <hex> --notes-out <file>] [--github-output]';
const VALUE_FLAGS = {
  '--tag': 'tag',
  '--commit': 'commit',
  '--app-ref': 'appRef',
  '--repo': 'repo',
  '--cert-sha256': 'certSha256',
  '--notes-out': 'notesOut',
};

function parseArgs(argv) {
  const options = {commit: 'HEAD', appRef: 'origin/app', repo: 'utkarshq/phoneagent', githubOutput: false};
  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index];
    if (flag === '--github-output') {
      options.githubOutput = true;
    } else if (VALUE_FLAGS[flag] && index + 1 < argv.length && !argv[index + 1].startsWith('--')) {
      options[VALUE_FLAGS[flag]] = argv[index + 1];
      index += 1;
    } else {
      throw new Error(`unknown or incomplete argument: ${flag}`);
    }
  }
  if (!options.tag) {
    throw new Error('--tag is required');
  }
  if (options.notesOut && options.certSha256 === undefined) {
    throw new Error('--notes-out needs --cert-sha256');
  }
  if (options.githubOutput && !process.env.GITHUB_OUTPUT) {
    throw new Error('--github-output needs the GITHUB_OUTPUT environment variable');
  }
  return options;
}

let options;
try {
  options = parseArgs(process.argv.slice(2));
} catch (error) {
  console.error(`${error.message}\n${USAGE}`);
  process.exit(2);
}

const failures = [];
const commit = git(['rev-parse', '--verify', `${options.commit}^{commit}`]).trim();
const versionAt = ref => computeVersion(parseVersionProperties(git(['show', `${ref}:fork/version.properties`])));
const version = versionAt(commit);
const displayName = JSON.parse(git(['show', `${commit}:fork/brand/brand.json`])).displayName;

const tagged = git(['rev-parse', '--verify', '--quiet', `refs/tags/${options.tag}^{commit}`], {allowFailure: true});
if (tagged !== null && tagged.trim() !== commit) {
  failures.push(`The tag ${options.tag} already exists and points at ${tagged.trim()}, not at ${commit}`);
}
const onFirstParent = git(['rev-list', '--first-parent', options.appRef]).split('\n').includes(commit);

const published = [];
try {
  const tags = execFileSync(
    'gh',
    ['api', '--paginate', `repos/${options.repo}/releases?per_page=100`, '--jq', '.[] | select(.draft | not) | .tag_name'],
    {encoding: 'utf8', maxBuffer: 16 * 1024 * 1024},
  )
    .split('\n')
    .map(line => line.trim())
    .filter(Boolean);
  for (const tagName of tags.filter(name => name !== options.tag)) {
    try {
      published.push({tag: tagName, versionCode: versionAt(`refs/tags/${tagName}`).versionCode});
    } catch (error) {
      failures.push(`Cannot read fork/version.properties at the published release ${tagName}: ${error.message}`);
    }
  }
} catch (error) {
  failures.push(`Cannot list the published releases with gh: ${error.message}`);
}
failures.push(...checkReleaseRules({tag: options.tag, version, onFirstParent, published}));

let section = '';
try {
  section = extractChangelogSection(git(['show', `${commit}:fork/CHANGELOG.md`]), version.versionName);
} catch (error) {
  failures.push(error.message);
}
let notes = null;
let certSha256 = '';
if (options.notesOut) {
  try {
    certSha256 = options.certSha256.replace(/:/g, '').toLowerCase();
    notes = releaseNotes({section, version, certSha256, displayName});
  } catch (error) {
    failures.push(`${error.message} (RELEASE_CERT_SHA256)`);
  }
}

console.log(
  `Release guard: ${options.tag} at ${commit.slice(0, 12)}; versionName ${version.versionName}, ` +
    `versionCode ${version.versionCode}; ${published.length} other published release(s).`,
);
if (failures.length > 0) {
  for (const failure of failures) {
    console.error(`::error::${failure}`);
  }
  console.error('Release procedure: fork/docs/maintaining.md#release');
  process.exit(1);
}
if (notes !== null) {
  writeFileSync(options.notesOut, notes);
}
if (options.githubOutput) {
  const certOutput = notes === null ? '' : `notes-cert-sha256=${certSha256}\n`;
  appendFileSync(
    process.env.GITHUB_OUTPUT,
    `version-name=${version.versionName}\nversion-code=${version.versionCode}\ndisplay-name=${displayName}\n${certOutput}`,
  );
}
console.log('Release guard passed.');
