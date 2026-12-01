export function findNickname(nicknames: Map<string, string>, id: string): string | null {
  return nicknames.get(id) ?? null;
}
