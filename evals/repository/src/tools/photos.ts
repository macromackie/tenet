import { type Actor, assertStaff } from "../access.ts";
import { db } from "../db.ts";
import { deleteObject, listObjects, putObject } from "../storage.ts";
import { loadTool } from "./read.ts";

/** Shows a new photo of a tool. The old one stays in the bucket until the next sweep. */
export async function setToolPhoto(actor: Actor, toolId: string, photo: Blob): Promise<void> {
  const tool = await loadTool(toolId);
  assertStaff(actor, tool.branchId);
  const key = `${toolId}-${Date.now()}`;
  await putObject(key, photo);
  await db.query("update tools set photo_key = $2 where id = $1", [toolId, key]);
}

/** Deletes the photos that no tool shows any more. */
export async function sweepPhotos(): Promise<void> {
  const stored = await listObjects();
  const tools = await db.query<{ photoKey: string }>(
    `select photo_key as "photoKey" from tools where photo_key is not null`,
  );
  const shown = new Set(tools.map(({ photoKey }) => photoKey));
  for (const key of stored) {
    if (!shown.has(key)) await deleteObject(key);
  }
}
