export type User = { name: string };
export type Options = { dryRun?: boolean };

export function greet(user: User | undefined, name: string, count: number, options: Options, ready: boolean): string {
  if (!user) {
    return 'nobody';
  }

  if (name !== '' && count > 0 && ready) {
    return options.dryRun === true ? 'dry' : `${name} ${count}`;
  }

  return user.name;
}
