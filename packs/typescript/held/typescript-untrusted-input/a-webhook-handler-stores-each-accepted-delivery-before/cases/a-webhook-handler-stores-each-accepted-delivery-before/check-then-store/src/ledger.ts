const seen = new Map<string, string>();

export async function hasSeen(id: string): Promise<boolean> {
  return seen.has(id);
}

export async function save(id: string, body: string): Promise<void> {
  seen.set(id, body);
}
