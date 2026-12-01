export type User = { id: string; name: string };

export function byId(users: readonly User[]): { [id: string]: User } {
  const index: { [id: string]: User } = {};

  for (const user of users) {
    index[user.id] = user;
  }

  return index;
}
