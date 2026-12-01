export function delay(attempt: number): number {
  let milliseconds = 0;

  switch (attempt) {
    case 0:
      milliseconds = 0;
      break;
    case 1:
      milliseconds = 100;
      break;
    default:
      milliseconds = 500;
  }

  return milliseconds;
}
