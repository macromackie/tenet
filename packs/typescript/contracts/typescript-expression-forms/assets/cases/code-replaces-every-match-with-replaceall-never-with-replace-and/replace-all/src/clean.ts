export function clean(text: string): string {
  return text.replaceAll(/\s+/gv, ' ');
}
