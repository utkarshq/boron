const CERT_SHA256 = /^[0-9a-f]{64}$/;

export function extractChangelogSection(markdown, versionName) {
  const lines = markdown.split(/\r?\n/);
  const heading = `## ${versionName}`;
  const starts = lines.flatMap((line, index) => (line.trim() === heading ? [index] : []));
  if (starts.length === 0) {
    throw new Error(`fork/CHANGELOG.md has no "${heading}" section`);
  }
  if (starts.length > 1) {
    throw new Error(`fork/CHANGELOG.md has ${starts.length} "${heading}" sections; merge them into one`);
  }
  const start = starts[0];
  const next = lines.findIndex((line, index) => index > start && /^#{1,2} /.test(line));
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
