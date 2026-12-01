type Table = {
  exists(where: { id: string }): Promise<boolean>;
  update(set: Record<string, unknown>, where: { id: string; version: number }): Promise<number>;
};
type Outcome = { kind: 'conflict' } | { kind: 'missing' } | { kind: 'saved'; version: number };

export async function updateDocument(documents: Table, id: string, expected: number, body: string): Promise<Outcome> {
  const changed = await documents.update({ body, version: expected + 1 }, { id, version: expected });

  if (changed === 1) {
    return { kind: 'saved', version: expected + 1 };
  }

  return (await documents.exists({ id })) ? { kind: 'conflict' } : { kind: 'missing' };
}
