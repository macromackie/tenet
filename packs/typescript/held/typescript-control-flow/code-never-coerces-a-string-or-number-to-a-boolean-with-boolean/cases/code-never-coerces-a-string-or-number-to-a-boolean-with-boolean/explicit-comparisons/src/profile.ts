export function describe(name: string, visits: number): string {
  const named = name !== '';
  const returning = visits > 0;

  return named && returning ? `${name} is back` : 'new visitor';
}
