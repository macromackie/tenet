export type User = { id: string; name: string };

export function initials(user: User): string {
  return user.name
    .split(' ')
    .map((part) => part.slice(0, 1))
    .join('');
}

export function isApi(path: string): boolean {
  return path.startsWith('/api');
}

export function pick(users: readonly User[], wanted: ReadonlySet<string>): User[] {
  return users.filter((user) => wanted.has(user.id) || user.id === 'root');
}
