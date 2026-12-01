const ROLE_LEVELS: ReadonlyMap<string, number> = new Map([
  ['admin', 3],
  ['editor', 2],
  ['viewer', 1],
]);

export function level(role: string): number {
  return ROLE_LEVELS.get(role) ?? 0;
}

export function countRoles(roles: readonly string[]): number {
  const seen = new Set<string>();

  for (const role of roles) {
    seen.add(role);
  }

  return seen.size;
}
