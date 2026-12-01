export function isValidName(name: string): boolean {
  return name.length > 0 && name.length <= 64;
}
