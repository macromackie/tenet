import { callService } from "./outbound.ts";

export async function putObject(key: string, content: Blob): Promise<void> {
  await callService("bucket", `/objects/${key}`, {
    method: "PUT",
    headers: { "content-type": content.type },
    body: content,
  });
}

export async function deleteObject(key: string): Promise<void> {
  await callService("bucket", `/objects/${key}`, { method: "DELETE" });
}

/** The key of every object in the bucket. The service hands them out a page at a time. */
export async function listObjects(): Promise<string[]> {
  const keys: string[] = [];
  let next: string | null = "";
  while (next !== null) {
    const response = await callService("bucket", `/objects?from=${encodeURIComponent(next)}`, {
      method: "GET",
    });
    const page = (await response.json()) as { keys: string[]; next: string | null };
    keys.push(...page.keys);
    next = page.next;
  }
  return keys;
}
