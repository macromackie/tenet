export function isOpen(status: string | undefined, count: number): boolean {
  return status !== undefined && status === 'open' && count !== 0;
}
