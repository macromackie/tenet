type Receipt = { fingerprint: string; response: string };
type Database = { find(key: string): Promise<Receipt | undefined> };

export async function replay(database: Database, key: string, fingerprint: string): Promise<string | undefined> {
  const receipt = await database.find(key);

  return receipt?.response;
}
