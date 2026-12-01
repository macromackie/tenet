import { MAX_NAME_LENGTH } from './limits.ts';

export function toColumn(name: string): string {
  return name.slice(0, MAX_NAME_LENGTH);
}
