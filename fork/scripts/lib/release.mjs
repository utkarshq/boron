import {git} from './git.mjs';
import {computeVersion, parseVersionProperties} from './version.mjs';

const CERT_SHA256 = /^[0-9a-f]{64}$/;

export function readmeFingerprint(markdown) {
  const values = new Set([...markdown.matchAll(/(?<!`)(`+) ?([0-9a-f]{64}) ?\1(?!`)/gi)].map(match => match[2].toLowerCase()));
  if (values.size === 0) throw new Error('.github/README.md publishes no certificate fingerprint');
  if (values.size > 1) throw new Error('.github/README.md publishes more than one certificate fingerprint');
  return [...values][0];
}

export function checkCertificateContinuity({current, certSha256, published}) {
  const failures = [];
  if (certSha256 !== undefined && certSha256 !== current) {
    failures.push(`RELEASE_CERT_SHA256 (${certSha256}) differs from the fingerprint in .github/README.md (${current})`);
  }
  for (const {tag, fingerprint} of published) {
    if (fingerprint !== current) {
      failures.push(`The fingerprint in .github/README.md (${current}) differs from ${fingerprint} at the published release ${tag}`);
    }
  }
  return failures;
}

export function isFirstParent(cwd, commit, appRef) {
  return git(['rev-list', '--first-parent', appRef], {cwd}).split('\n').includes(commit);
}

export function publishedReleaseFacts(cwd, tags) {
  return tags.map(tag => {
    try {
      const ref = `refs/tags/${tag}`;
      const version = computeVersion(parseVersionProperties(git(['show', `${ref}:fork/version.properties`], {cwd})));
      const fingerprint = readmeFingerprint(git(['show', `${ref}:.github/README.md`], {cwd}));
      return {tag, versionCode: version.versionCode, fingerprint};
    } catch (error) {
      throw new Error(`At the published release ${tag}: ${error.message}`);
    }
  });
}

export function normalizeCertificateSha256(value) {
  const normalized = value.replace(/:/g, '').toLowerCase();
  if (!CERT_SHA256.test(normalized)) {
    throw new Error('RELEASE_CERT_SHA256 must be 64 hex characters after removing colons');
  }
  return normalized;
}

export function validateDisplayName(name) {
  if (typeof name !== 'string' || !/^[A-Za-z0-9 ._:/-]+$/.test(name)) {
    throw new Error('fork/brand/brand.json: displayName must use only letters, digits, spaces, and . _ : / -');
  }
  return name;
}

export function extractChangelogSection(markdown, versionName) {
  const lines = markdown.split(/\r?\n/);
  const heading = `## ${versionName}`;
  let fence = null;
  const headings = [];
  for (const [index, raw] of lines.entries()) {
    if (!/^ {0,3}[^ \t]/.test(raw)) continue;
    const line = raw.trim();
    const marker = line.match(/^(`{3,}|~{3,})(.*)$/);
    if (fence) {
      if (marker && marker[1][0] === fence[0] && marker[1].length >= fence.length && marker[2].trim() === '') fence = null;
      continue;
    }
    if (marker && (marker[1][0] !== '`' || !marker[2].includes('`'))) {
      fence = marker[1];
      continue;
    }
    if (/^#{1,2} /.test(line)) headings.push({index, line});
  }
  const starts = headings.filter(item => item.line === heading).map(item => item.index);
  if (starts.length === 0) {
    throw new Error(`fork/CHANGELOG.md has no "${heading}" section`);
  }
  if (starts.length > 1) {
    throw new Error(`fork/CHANGELOG.md has ${starts.length} "${heading}" sections; merge them into one`);
  }
  const start = starts[0];
  const next = headings.find(item => item.index > start)?.index ?? -1;
  const section = lines
    .slice(start + 1, next === -1 ? lines.length : next)
    .join('\n')
    .trim();
  if (section === '') {
    throw new Error(`The "## ${versionName}" section of fork/CHANGELOG.md is empty`);
  }
  return section;
}

export function checkReleaseRules({tag, version, onFirstParent, published}) {
  const failures = [];
  const expected = `v${version.versionName}`;
  if (tag !== expected) {
    failures.push(`The tag ${tag} does not match fork/version.properties, which gives ${expected}`);
  }
  if (!onFirstParent) {
    failures.push(
      'The commit to release is not on the first-parent history of the app branch; tag a merge commit of app',
    );
  }
  for (const release of published) {
    if (release.tag !== tag && version.versionCode <= release.versionCode) {
      failures.push(
        `versionCode ${version.versionCode} is not greater than ${release.versionCode} of the published release ${release.tag}`,
      );
    }
  }
  return failures;
}

export function releaseNotes({section, version, certSha256, displayName}) {
  if (!CERT_SHA256.test(certSha256 ?? '')) {
    throw new Error('The certificate SHA-256 must be 64 lowercase hex characters without colons');
  }
  return [
    section,
    '',
    '---',
    '',
    `Unofficial build: ${displayName} is a fork of [PocketPal AI](https://github.com/a-ghorbani/pocketpal-ai) and is not affiliated with it.`,
    '',
    `- Upstream base: PocketPal AI ${version.upstreamVersionName}`,
    `- versionCode: ${version.versionCode}`,
    `- Signing certificate SHA-256: \`${certSha256}\``,
    '',
    'Check the download with `sha256sum -c SHA256SUMS.txt` and its signer with `apksigner verify --print-certs`.',
    '',
  ].join('\n');
}
