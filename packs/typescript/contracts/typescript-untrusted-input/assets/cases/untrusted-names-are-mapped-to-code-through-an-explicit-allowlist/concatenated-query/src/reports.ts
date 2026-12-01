type Db = { readonly query: (text: string) => Promise<unknown[]> };

export function findUser(db: Db, name: string): Promise<unknown[]> {
  return db.query(`select * from users where name = '${name}'`);
}
