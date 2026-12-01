type Db = { readonly query: (text: string, values: readonly unknown[]) => Promise<unknown[]> };

const REPORTS: Record<string, () => string> = {
  daily: () => 'daily',
  weekly: () => 'weekly',
};

export function runReport(name: string): string {
  if (!Object.hasOwn(REPORTS, name)) {
    throw new Error(`unknown report ${JSON.stringify(name)}`);
  }

  return REPORTS[name]!();
}

export function findUser(db: Db, name: string): Promise<unknown[]> {
  return db.query('select * from users where name = $1', [name]);
}
