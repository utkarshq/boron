export const MARKER = 'explicit-post';
export const MARKER_FILE = 'node_modules/llama.rn/vendor/llama.cpp/src/llama-model.cpp';
export const REFRESH_DOC = 'fork/docs/maintaining.md#refresh-the-fork-patch';

export function parsePatchFileName(fileName) {
  const match = /^(.+)\+([^+]+)\.patch$/.exec(fileName);
  if (!match) {
    throw new Error(`${fileName} is not named <package>+<version>.patch`);
  }
  return {fileName, name: match[1].replace(/\+/g, '/'), version: match[2]};
}

export function patchTargets(patchText) {
  return [...patchText.matchAll(/^diff --git a\/(\S+) b\/\S+$/gm)].map(match => match[1]);
}

export function patchFailureMessage(patches) {
  return [
    'fork postinstall: a fork patch could not be applied, or its marker is missing.',
    ...patches.map(patch => `  ${patch.fileName} targets ${patch.name} ${patch.version}; installed: ${patch.installed}`),
    `Refresh the patch for the installed version: ${REFRESH_DOC}`,
  ].join('\n');
}
