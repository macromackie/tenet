export function find(id: string | undefined, names: Map<string, string>): string {
  if (id === undefined) return 'none';

  return names.get(id) ?? 'missing';
}
