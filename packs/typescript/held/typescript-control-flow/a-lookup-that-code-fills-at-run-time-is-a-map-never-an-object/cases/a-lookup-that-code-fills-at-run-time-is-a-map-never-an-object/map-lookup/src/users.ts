export type User = { id: string; name: string };

export function byId(users: readonly User[]): Map<string, User> {
  const index = new Map<string, User>();

  for (const user of users) {
    index.set(user.id, user);
  }

  return index;
}
