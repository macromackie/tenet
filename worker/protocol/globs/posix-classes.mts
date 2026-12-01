/** The POSIX classes a glob class may name, as `[[:digit:]]`, with the ASCII ranges the engine's glob library gives them. */
import type { ClassRange } from './glob-token.mts';

/** The ranges of each POSIX class name. */
export const POSIX_CLASSES: ReadonlyMap<string, readonly ClassRange[]> = new Map([
  [
    'alnum',
    [
      { first: '0', last: '9' },
      { first: 'A', last: 'Z' },
      { first: 'a', last: 'z' },
    ],
  ],
  [
    'alpha',
    [
      { first: 'A', last: 'Z' },
      { first: 'a', last: 'z' },
    ],
  ],
  [
    'blank',
    [
      { first: '\t', last: '\t' },
      { first: ' ', last: ' ' },
    ],
  ],
  [
    'cntrl',
    [
      { first: '\u0000', last: '\u001F' },
      { first: '\u007F', last: '\u007F' },
    ],
  ],
  ['digit', [{ first: '0', last: '9' }]],
  ['graph', [{ first: '!', last: '~' }]],
  ['lower', [{ first: 'a', last: 'z' }]],
  ['print', [{ first: ' ', last: '~' }]],
  [
    'punct',
    [
      { first: '!', last: '/' },
      { first: ':', last: '@' },
      { first: '[', last: '`' },
      { first: '{', last: '~' },
    ],
  ],
  [
    'space',
    [
      { first: '\t', last: '\r' },
      { first: ' ', last: ' ' },
    ],
  ],
  ['upper', [{ first: 'A', last: 'Z' }]],
  [
    'xdigit',
    [
      { first: '0', last: '9' },
      { first: 'A', last: 'F' },
      { first: 'a', last: 'f' },
    ],
  ],
]);
