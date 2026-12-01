export function drain(queue: string[], isTrue: boolean): number {
  let count = 0;

  while (queue.length > 0 && !isTrue) {
    queue.pop();
    count += 1;
  }

  do {
    count -= 1;
  } while (count > 100);

  return count;
}
