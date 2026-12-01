import type { Database } from './database.ts';

export class OrderRepository {
  readonly #database: Database;

  constructor(database: Database) {
    this.#database = database;
  }

  find(id: string) {
    return this.#database.query('select * from orders where id = ?', [id]);
  }
}
