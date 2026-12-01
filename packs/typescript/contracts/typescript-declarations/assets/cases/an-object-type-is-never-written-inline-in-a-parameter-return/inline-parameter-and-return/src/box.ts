export function area(box: { width: number; height: number }): { value: number } {
  return { value: box.width * box.height };
}
