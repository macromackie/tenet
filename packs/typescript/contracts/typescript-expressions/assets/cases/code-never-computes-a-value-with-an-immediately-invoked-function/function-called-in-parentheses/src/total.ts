export const TOTAL = (function () {
  let sum = 0;

  for (const line of [1, 2, 3]) {
    sum += line;
  }

  return sum;
}());
