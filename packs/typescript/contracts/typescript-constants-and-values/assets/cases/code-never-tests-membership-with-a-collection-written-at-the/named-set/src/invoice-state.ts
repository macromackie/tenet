const OPEN_STATES = new Set(['draft', 'sent']);

export function isOpen(state: string): boolean {
  return OPEN_STATES.has(state);
}
