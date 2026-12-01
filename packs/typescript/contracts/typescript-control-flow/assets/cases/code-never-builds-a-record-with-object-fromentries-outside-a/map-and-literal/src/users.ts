export type User = { id: string; name: string };
export type Mode = 'read' | 'write';

const LABELS: Record<Mode, string> = { read: 'Read', write: 'Write' };

export function index(users: readonly User[]): Map<string, User> {
  return new Map(users.map((user) => [user.id, user]));
}

export function label(mode: Mode): string {
  return LABELS[mode];
}
