import { db } from '../db';

export async function getUser(id: string): Promise<Response> {
  const { passwordHash, internalNotes, ...visible } = await db.users.get(id);

  return Response.json(visible);
}
