import { Pool } from 'pg';

const pool = new Pool();

export async function run(text: string, values: unknown[]): Promise<unknown[]> {
  const result = await pool.query(text, values);

  return result.rows;
}
