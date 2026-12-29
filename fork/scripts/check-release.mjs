import {execFileSync} from 'node:child_process';
import {appendFileSync, writeFileSync} from 'node:fs';
import {git} from './lib/git.mjs';
import {checkReleaseRules, extractChangelogSection, releaseNotes, readmeFingerprint, checkCertificateContinuity, isFirstParent, publishedReleaseFacts, validateDisplayName} from './lib/release.mjs';
import {repoRoot} from './lib/paths.mjs';
import {computeVersion, parseVersionProperties} from './lib/version.mjs';

const USAGE =
  'usage: node fork/scripts/check-release.mjs --tag <tag> [--commit <ref>] [--app-ref <ref>] [--repo <owner/name>] ' +
  '[--cert-sha256 <hex>] [--notes-out <file>] [--github-output]';
const VALUE_FLAGS = {
  '--tag': 'tag',
  '--commit': 'commit',
  '--app-ref': 'appRef',
  '--repo': 'repo',
  '--cert-sha256': 'certSha256',
  '--notes-out': 'notesOut',
};

function parseArgs(argv) {
  const options = {commit: 'HEAD', appRef: 'refs/remotes/origin/app', repo: 'utkarshq/phoneagent', githubOutput: false};
  const seen = new Set();
  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index];
    if (flag === '--github-output' || Object.hasOwn(VALUE_FLAGS, flag)) {
      if (seen.has(flag)) throw new Error(`${flag} was given more than once`);
      seen.add(flag);
    }
    if (flag === '--github-output') {
      options.githubOutput = true;
    } else if (Object.hasOwn(VALUE_FLAGS, flag) && index + 1 < argv.length && !argv[index + 1].startsWith('--')) {
      options[VALUE_FLAGS[flag]] = argv[index + 1];
      index += 1;
    } else {
      throw new Error(`unknown or incomplete argument: ${flag}`);
    }
  }
  if (!options.tag) {
    throw new Error('--tag is required');
  }
  if (!options.appRef.startsWith('refs/')) {
    throw new Error('--app-ref must be a full ref name that starts with refs/');
  }
  if (options.commit !== 'HEAD' && !options.commit.startsWith('refs/') && !/^[0-9a-f]{40}$/i.test(options.commit)) {
    throw new Error('--commit must be HEAD, a full ref name that starts with refs/, or a 40-character commit ID');
  }
  if (options.notesOut !== undefined && options.certSha256 === undefined) {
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

function main(options) {
const failures = [];
const commit = git(['rev-parse', '--verify', `${options.commit}^{commit}`]).trim();
const versionAt = ref => computeVersion(parseVersionProperties(git(['show', `${ref}:fork/version.properties`])));
const version = versionAt(commit);
const displayName = validateDisplayName(JSON.parse(git(['show', `${commit}:fork/brand/brand.json`])).displayName);
const current = readmeFingerprint(git(['show', `${commit}:.github/README.md`]));
let certSha256;
if (options.certSha256 !== undefined) {
  certSha256 = options.certSha256.replace(/:/g, '').toLowerCase();
  if (!/^[0-9a-f]{64}$/.test(certSha256)) throw new Error('RELEASE_CERT_SHA256 must be 64 hex characters after removing colons');
}

const tagged = git(['rev-parse', '--verify', '--quiet', `refs/tags/${options.tag}^{commit}`], {allowFailure: true});
if (tagged !== null && tagged.trim() !== commit) {
  failures.push(`The tag ${options.tag} already exists and points at ${tagged.trim()}, not at ${commit}`);
}
const onFirstParent = isFirstParent(repoRoot, commit, options.appRef);

let tags;
try {
  tags = execFileSync(
    'gh',
    ['api', '--paginate', `repos/${options.repo}/releases?per_page=100`, '--jq', '.[] | select(.draft | not) | .tag_name'],
    {encoding: 'utf8', maxBuffer: 16 * 1024 * 1024},
  )
    .split('\n')
    .map(line => line.trim())
    .filter(Boolean);
} catch (error) {
  throw new Error(`Cannot list the published releases with gh: ${error.message}`);
}
const published = publishedReleaseFacts(repoRoot, tags.filter(name => name !== options.tag));
failures.push(...checkReleaseRules({tag: options.tag, version, onFirstParent, published}));
failures.push(...checkCertificateContinuity({current, certSha256, published}));

let section = '';
try {
  section = extractChangelogSection(git(['show', `${commit}:fork/CHANGELOG.md`]), version.versionName);
} catch (error) {
  failures.push(error.message);
}
let notes = null;
if (options.notesOut !== undefined) {
  try {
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
    console.error(`::error::${String(failure).replace(/[\r\n]+/g, ' ')}`);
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
}
try {
  main(options);
} catch (error) {
  console.error(`::error::${String(error.message).replace(/[\r\n]+/g, ' ')}`);
  process.exitCode = 1;
}
