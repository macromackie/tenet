import { sql } from './db.ts';

const LOADERS = new Map<string, () => Promise<{ readonly run: () => string }>>([
  ['daily', () => import('./daily.ts')],
  ['weekly', () => import('./weekly.ts')],
]);

export async function runReport(name: string): Promise<string> {
  const load = LOADERS.get(name);

  if (load === undefined) {
    throw new Error(`unknown report ${JSON.stringify(name)}`);
  }

  return (await load()).run();
}

export function userQuery(name: string): { readonly text: string; readonly values: unknown[] } {
  return sql`select * from users where name = ${name}`;
}
