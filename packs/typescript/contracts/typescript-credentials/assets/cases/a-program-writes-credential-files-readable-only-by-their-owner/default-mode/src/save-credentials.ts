import { renameSync, writeFileSync } from 'node:fs';

export function saveCredentials(path: string, json: string): void {
  const temporary = `${path}.tmp`;

  writeFileSync(temporary, json);
  renameSync(temporary, path);
}
