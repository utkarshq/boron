import {execFileSync} from 'node:child_process';
import {repoRoot} from './paths.mjs';

export function git(args, {cwd = repoRoot, allowFailure = false} = {}) {
  try {
    return execFileSync('git', args, {
      cwd,
      encoding: 'utf8',
      maxBuffer: 256 * 1024 * 1024,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (error) {
    if (allowFailure && typeof error.status === 'number' && error.status !== 0 && !error.signal) {
      return null;
    }
    const detail = error.stderr ? String(error.stderr).trim() : error.message;
    throw new Error(`git ${args.join(' ')} failed: ${detail}`);
  }
}

export function splitNul(output) {
  return output.split('\0').filter(Boolean);
}
