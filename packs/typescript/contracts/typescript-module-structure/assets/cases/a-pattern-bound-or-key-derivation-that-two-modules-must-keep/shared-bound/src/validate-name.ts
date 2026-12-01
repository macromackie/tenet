import { MAX_NAME_LENGTH } from './limits.ts';

export function isValidName(name: string): boolean {
  return name.length > 0 && name.length <= MAX_NAME_LENGTH;
}
