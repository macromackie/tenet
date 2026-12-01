export function notify(users: readonly { active: boolean; id: string }[], send: (id: string) => void): void {
  users
    .filter((user) => user.active)
    .map((user) => send(user.id));
}
