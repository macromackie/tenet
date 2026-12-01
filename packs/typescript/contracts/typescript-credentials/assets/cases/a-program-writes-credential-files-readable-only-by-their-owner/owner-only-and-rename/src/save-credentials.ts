import { renameSync, rmSync, writeFileSync } from 'node:fs';

export function saveCredentials(path: string, json: string): void {
  const temporary = `${path}.tmp`;

  // A stale temporary file would keep its own mode, so it is removed and the new one is created exclusively.
  rmSync(temporary, { force: true });
  writeFileSync(temporary, json, { flag: 'wx', mode: 0o600 });
  renameSync(temporary, path);
}
