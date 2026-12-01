const dash = /-/v;

export function clean(text: string, base: string): string {
  const first = text.replace(dash, '_');
  const literal = first.replace('.', '/g');

  return literal.replaceAll('-', '_').replace(base, '');
}
