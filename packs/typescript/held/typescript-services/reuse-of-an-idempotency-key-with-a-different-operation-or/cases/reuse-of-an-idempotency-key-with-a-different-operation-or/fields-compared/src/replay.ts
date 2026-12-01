type Receipt = { cents: number; operation: string; response: string };
type Request = { cents: number; operation: string };
type Database = { find(key: string): Promise<Receipt | undefined> };

export class KeyConflict extends Error {}

export async function replay(database: Database, key: string, request: Request): Promise<string | undefined> {
  const stored = await database.find(key);

  if (stored === undefined) {
    return undefined;
  }

  const same = stored.operation === request.operation && stored.cents === request.cents;

  if (!same) {
    throw new KeyConflict(`key ${key} was used for another request`);
  }

  return stored.response;
}
