export function word(name: string): RegExp {
  return new RegExp(`^${name}$`, 'i');
}
