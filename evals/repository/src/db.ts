import { SQL } from "bun";
import { config } from "./config.ts";

const pool = new SQL(config.databaseUrl, { max: 10 });

/** Something that runs a query: the pool, or one open transaction. */
export type Tx = {
  query<Row>(text: string, values?: unknown[]): Promise<Row[]>;
};

/** For a single statement. Statements that belong together go in a `transaction`. */
export const db: Tx = {
  query: async (text, values) => [...(await pool.unsafe(text, values))],
};

/** Runs `work` so that all of its queries take effect, or none when it throws. */
export function transaction<Result>(work: (tx: Tx) => Promise<Result>): Promise<Result> {
  return pool.begin((connection) =>
    work({ query: async (text, values) => [...(await connection.unsafe(text, values))] }),
  );
}
