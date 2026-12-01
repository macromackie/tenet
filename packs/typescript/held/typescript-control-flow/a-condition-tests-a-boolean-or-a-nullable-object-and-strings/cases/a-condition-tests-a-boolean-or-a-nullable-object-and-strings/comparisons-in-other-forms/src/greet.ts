export type User = { name: string };
export type Options = { dryRun?: boolean };

export function greet(user: User | undefined, name: string, count: number, options: Options): string {
  const named = name.length > 0;
  const counted = count !== 0;
  const label = options.dryRun === undefined ? 'live' : 'dry';

  return user !== undefined && named && counted ? `${user.name} ${label}` : label;
}
