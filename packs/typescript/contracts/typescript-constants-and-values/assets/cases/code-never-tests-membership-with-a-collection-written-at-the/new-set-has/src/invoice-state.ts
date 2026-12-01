export function isOpen(state: string): boolean {
  return new Set(['draft', 'sent']).has(state);
}
