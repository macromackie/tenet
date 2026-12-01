import path from 'node:path';

export function readNotePath(folder: string): string {
  return path.join(folder, 'note.md');
}
