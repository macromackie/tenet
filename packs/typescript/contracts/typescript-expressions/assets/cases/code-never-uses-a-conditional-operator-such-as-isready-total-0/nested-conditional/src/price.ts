export function sizeOf(count: number): string {
  return count > 100 ? 'large' : count > 10 ? 'medium' : 'small';
}
