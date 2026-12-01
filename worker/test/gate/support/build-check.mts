/** Builds a candidate check for gate tests. */

import type { CheckEntry } from '../../../protocol/index.mts';

/** Input of `buildCheck`. Without `files`, the check claims one file whose hash is derived from its name. */
export type BuildCheckInput = { readonly files?: CheckEntry['files']; readonly name: string };

/**
 * A check named `name` runs `node <name>`. The gate ignores the files a keeper claims and records every file under
 * `assets/checks/`, so a listed check in a project without that folder is built with `files: {}`.
 */
export function buildCheck({ name, files = { [`checks/${name}`]: `blake3:${name}` } }: BuildCheckInput): CheckEntry {
  return { files, run: ['node', name] };
}
