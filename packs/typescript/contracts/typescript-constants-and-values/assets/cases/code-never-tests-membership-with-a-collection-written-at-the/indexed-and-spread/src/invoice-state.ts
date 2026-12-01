const STATE_GROUPS = [['draft', 'sent'], ['paid']];

export function isOpen(state: string): boolean {
  return STATE_GROUPS[0].includes(state);
}

export function isKnown({ extra, state }: { extra: readonly string[]; state: string }): boolean {
  return [...extra].includes(state);
}
