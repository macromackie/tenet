export type User = { id: string; name: string };

export function index(users: readonly User[]): Record<string, User> {
  return Object.fromEntries(users.map((user) => [user.id, user]));
}
