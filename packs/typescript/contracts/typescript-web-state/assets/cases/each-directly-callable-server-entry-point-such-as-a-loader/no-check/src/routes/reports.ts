import { db } from '../db';

export async function loader() {
  return db.reports.list();
}
