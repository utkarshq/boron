import {resolve} from 'node:path';
import {fileURLToPath} from 'node:url';

export const forkDir = resolve(fileURLToPath(new URL('../..', import.meta.url)));
export const repoRoot = resolve(forkDir, '..');
