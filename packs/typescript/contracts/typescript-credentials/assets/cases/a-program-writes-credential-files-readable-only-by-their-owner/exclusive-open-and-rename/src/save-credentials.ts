import { closeSync, fsyncSync, openSync, renameSync, writeSync } from 'node:fs';

export function saveCredentials(path: string, json: string): void {
  const staging = `${path}.${process.pid}.new`;
  const handle = openSync(staging, 'wx', 0o600);

  try {
    writeSync(handle, json);
    fsyncSync(handle);
  } finally {
    closeSync(handle);
  }

  renameSync(staging, path);
}
