export const state = { is: 'ready' };

export function readLabel(value: unknown): string {
  return typeof value === 'string' ? `value is ${value}` : state.is;
}
