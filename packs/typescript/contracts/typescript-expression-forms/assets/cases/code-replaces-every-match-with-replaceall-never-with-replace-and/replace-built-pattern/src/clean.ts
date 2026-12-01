export function clean(text: string): string {
  return text.replace(new RegExp('\\s+', 'gv'), ' ');
}
