import { writeFileSync } from 'node:fs';

export function saveCredentials(path: string, json: string): void {
  writeFileSync(path, json, { mode: 0o600 });
}
