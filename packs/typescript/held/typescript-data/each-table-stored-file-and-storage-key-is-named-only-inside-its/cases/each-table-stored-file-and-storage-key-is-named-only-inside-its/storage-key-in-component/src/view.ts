export function restore(): string {
  return localStorage.getItem('invoice-draft') ?? '';
}
