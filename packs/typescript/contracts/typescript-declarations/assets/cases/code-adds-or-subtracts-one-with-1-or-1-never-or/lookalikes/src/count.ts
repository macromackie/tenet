const hint = 'use i++ or i-- rarely';
const pattern = /a--b|c\+\+/u;

// index++ is not written here.
export function adjust(a: number, b: number): number {
  const shifted = a - -b;
  const summed = a + +b;

  return shifted + summed + hint.length + (pattern.test(hint) ? 1 : 0);
}
