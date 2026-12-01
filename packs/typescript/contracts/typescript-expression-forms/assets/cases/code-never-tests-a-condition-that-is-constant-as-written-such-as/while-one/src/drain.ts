export function drain(queue: string[]): void {
  while (1) {
    if (queue.pop() === undefined) {
      return;
    }
  }
}
