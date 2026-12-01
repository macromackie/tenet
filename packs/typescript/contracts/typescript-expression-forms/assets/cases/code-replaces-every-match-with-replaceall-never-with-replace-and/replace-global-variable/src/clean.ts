const spaces = /\s+/gv;

export function clean(text: string): string {
  return text.replace(spaces, ' ');
}
