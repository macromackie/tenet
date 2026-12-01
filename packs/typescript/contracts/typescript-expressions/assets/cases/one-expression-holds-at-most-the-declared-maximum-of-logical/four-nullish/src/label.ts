export function pickLabel(first?: string, second?: string, third?: string, fourth?: string): string {
  return first ?? second ?? third ?? fourth ?? 'none';
}
