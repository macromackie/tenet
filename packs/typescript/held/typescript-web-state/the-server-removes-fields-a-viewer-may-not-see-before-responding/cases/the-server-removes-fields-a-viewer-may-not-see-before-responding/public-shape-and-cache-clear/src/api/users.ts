import { db } from '../db';

export async function getUser(id: string): Promise<Response> {
  const user = await db.users.get(id);

  return Response.json({ id: user.id, name: user.name });
}
