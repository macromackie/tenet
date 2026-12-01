export function describe(kind: string, count: number): string {
  if (count === 0) return 'none';

  // one item reads in the singular
  if (count === 1) {
    return `one ${kind}`;
  }

  switch (kind) {
    case 'a':
      return 'alpha';
    case 'b': {
      const word = 'beta';

      return word;
    }
    default:
      throw new Error('return the unknown kind');
  }
}

export const names = ['a', 'b'].map((kind) => {
  return describe(kind, 2);
});
