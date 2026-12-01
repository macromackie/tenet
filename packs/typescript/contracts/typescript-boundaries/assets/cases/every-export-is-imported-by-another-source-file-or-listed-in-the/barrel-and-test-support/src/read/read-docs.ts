import { readPage } from './read-page.ts';

export function readDocs(slugs: readonly string[]): readonly string[] {
  return slugs.map(readPage);
}
