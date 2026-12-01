// The column holds 64 characters, like the check in validate-name.
export function toColumn(name: string): string {
  return name.slice(0, 64);
}
