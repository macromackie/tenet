import { db } from '../db';
import { requireViewer } from '../auth';

export async function loader({ request }: { readonly request: Request }) {
  const reports = await db.reports.list();
  const viewer = await requireViewer(request);

  if (!viewer.roles.includes('admin')) {
    throw new Response(null, { status: 403 });
  }

  return reports;
}
