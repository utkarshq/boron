const SKIP_PREFIXES = ['docs/', 'fork/docs/', 'fork/handoffs/', 'src/', '__mocks__/', 'jest/', 'e2e/'];
const SKIP_FILES = new Set([
  'fork/scripts/test.mjs',
  '.github/workflows/fork-checks.yml',
  '.github/workflows/fork-upstream-watch.yml',
]);
const ALWAYS_BUILD_PREFIXES = ['src/specs/'];

export function isSkippable(path) {
  return (
    path.endsWith('.md') ||
    SKIP_FILES.has(path) ||
    (path.startsWith('fork/') && path.endsWith('.test.mjs')) ||
    /^fork\/scripts\/check-[^/]+\.mjs$/.test(path) ||
    SKIP_PREFIXES.some(prefix => path.startsWith(prefix))
  );
}

export function decideApkScope({eventName, headRef = '', changedPaths = []}) {
  if (!eventName) {
    throw new Error('decideApkScope needs an eventName');
  }
  if (eventName !== 'pull_request') {
    return {build: true, reason: `${eventName} runs always build`};
  }
  if (headRef.startsWith('sync/')) {
    return {build: true, reason: `sync branch ${headRef}`};
  }
  const codegen = changedPaths.find(path => ALWAYS_BUILD_PREFIXES.some(prefix => path.startsWith(prefix)));
  if (codegen) {
    return {build: true, reason: `${codegen} feeds native codegen`};
  }
  if (changedPaths.length === 0) {
    return {build: true, reason: 'no changed files were found, so build to be safe'};
  }
  const relevant = changedPaths.find(path => !isSkippable(path));
  if (relevant) {
    return {build: true, reason: `${relevant} can change the APK`};
  }
  return {build: false, reason: `all ${changedPaths.length} changed files are on the skip list`};
}
