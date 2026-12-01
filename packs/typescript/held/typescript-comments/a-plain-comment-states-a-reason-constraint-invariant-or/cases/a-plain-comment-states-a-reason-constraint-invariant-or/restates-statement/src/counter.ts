export function countClicks(clicks: number[]): number {
  // Start the counter at zero.
  let counter = 0;

  for (const click of clicks) {
    // Add the click to the counter.
    counter += click;
  }

  // Return the counter.
  return counter;
}
