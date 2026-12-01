import { db } from '../db';
import { withRole } from '../auth/guard';

export const loader = withRole('admin', async () => db.reports.list());
