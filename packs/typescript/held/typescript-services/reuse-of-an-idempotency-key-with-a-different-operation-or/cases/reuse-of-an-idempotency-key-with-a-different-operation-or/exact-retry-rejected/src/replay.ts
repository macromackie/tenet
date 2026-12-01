type Receipt = { fingerprint: string; response: string };
type Database = { find(key: string): Promise<Receipt | undefined> };

export class KeyConflict extends Error {}

export async function replay(database: Database, key: string, fingerprint: string): Promise<string | undefined> {
  const receipt = await database.find(key);

  if (receipt !== undefined) {
    throw new KeyConflict(`key ${key} is already used`);
  }

  return undefined;
}
