const INTEGER = /^\d+$/;

export function parseVersionProperties(text) {
  const values = {};
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line === '' || line.startsWith('#')) {
      continue;
    }
    const separator = line.indexOf('=');
    if (separator < 1) {
      throw new Error(`fork/version.properties: malformed line "${line}"`);
    }
    values[line.slice(0, separator).trim()] = line.slice(separator + 1).trim();
  }
  return values;
}

export function computeVersion(values) {
  const {upstreamVersionName = '', upstreamVersionCode = '', forkRevision = ''} = values;
  if (!/^\d+\.\d+\.\d+$/.test(upstreamVersionName)) {
    throw new Error(`fork/version.properties: upstreamVersionName must look like 1.25.1, found "${upstreamVersionName}"`);
  }
  if (!INTEGER.test(upstreamVersionCode) || Number(upstreamVersionCode) < 1) {
    throw new Error(`fork/version.properties: upstreamVersionCode must be a positive integer, found "${upstreamVersionCode}"`);
  }
  if (!INTEGER.test(forkRevision) || Number(forkRevision) < 1 || Number(forkRevision) > 99) {
    throw new Error(`fork/version.properties: forkRevision must be an integer from 1 to 99, found "${forkRevision}"`);
  }
  const code = Number(upstreamVersionCode);
  const revision = Number(forkRevision);
  return {
    upstreamVersionName,
    upstreamVersionCode: code,
    forkRevision: revision,
    versionCode: code * 100 + revision,
    versionName: `${upstreamVersionName}-fork.${revision}`,
  };
}
