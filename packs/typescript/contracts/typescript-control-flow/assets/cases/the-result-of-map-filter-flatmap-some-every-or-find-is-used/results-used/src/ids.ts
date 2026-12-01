export async function load(ids: readonly string[], fetchOne: (id: string) => Promise<string>): Promise<string[]> {
  const loaded = await Promise.all(ids.map((id) => fetchOne(id)));
  const first = loaded.find((value) => value !== '');

  if (loaded.some((value) => value === first)) {
    return loaded.filter((value) => value !== '');
  }

  return loaded.flatMap((value) => [value]);
}
