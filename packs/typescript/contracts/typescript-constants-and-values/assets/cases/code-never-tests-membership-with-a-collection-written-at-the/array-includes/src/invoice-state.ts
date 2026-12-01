export function isOpen(state: string): boolean {
  return ['draft', 'sent'].includes(state);
}
