const FORK_WORKFLOW = /^\.github\/workflows\/fork-[^/]+\.yml$/;
const SECTIONS = new Map([
  ['## Hooks in upstream files', 'hooks'],
  ['## Disabled upstream workflows', 'disabledWorkflows'],
]);
const ROW = /^\|\s*`([^`]+)`\s*\|/;

export function isForkOwned(path) {
  return path.startsWith('fork/') || path === '.github/README.md' || FORK_WORKFLOW.test(path);
}

export function parseDelta(markdown) {
  const result = {hooks: [], disabledWorkflows: []};
  const seen = new Set();
  let section = null;
  for (const line of markdown.split(/\r?\n/)) {
    if (line.startsWith('## ')) {
      section = SECTIONS.get(line.trim()) ?? null;
      if (section) {
        seen.add(section);
      }
      continue;
    }
    const row = section ? ROW.exec(line) : null;
    if (row) {
      if (result[section].includes(row[1])) {
        throw new Error(`fork/DELTA.md lists ${row[1]} twice`);
      }
      result[section].push(row[1]);
    }
  }
  for (const [heading, key] of SECTIONS) {
    if (!seen.has(key)) {
      throw new Error(`fork/DELTA.md is missing the "${heading}" section`);
    }
  }
  return result;
}

export function checkDelta({changedPaths, workflowFiles, delta}) {
  const failures = [];
  const changedUpstream = new Set(changedPaths.filter(path => !isForkOwned(path)));
  const hooks = new Set(delta.hooks);
  for (const path of [...changedUpstream].sort()) {
    if (!hooks.has(path)) {
      failures.push(`${path} differs from upstream but is not listed in fork/DELTA.md`);
    }
  }
  for (const path of [...hooks].sort()) {
    if (isForkOwned(path)) {
      failures.push(`${path} is fork-owned and must not be listed as a hook`);
    } else if (!changedUpstream.has(path)) {
      failures.push(`${path} is listed in fork/DELTA.md but does not differ from upstream`);
    }
  }
  const disabled = new Set(delta.disabledWorkflows);
  const workflows = new Set(workflowFiles);
  for (const path of [...workflows].sort()) {
    if (!isForkOwned(path) && !disabled.has(path)) {
      failures.push(
        `${path} is an upstream workflow that fork/DELTA.md does not list as disabled; disable it with gh workflow disable and list it`,
      );
    }
  }
  for (const path of [...disabled].sort()) {
    if (!workflows.has(path)) {
      failures.push(`${path} is listed as a disabled workflow but is not in the tree`);
    }
  }
  return failures;
}
