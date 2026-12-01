export function describe(items: readonly string[], seen: Set<string>, limit: number, user: { name: string } | undefined): number {
  const count = items.length;
  const known = user && user.name.length;
  const shown = Math.min(items.length, limit);

  if (limit < items.length && items.length < 10) {
    return count + seen.size + shown + (known ?? 0);
  }

  for (let at = 0; at < items.length; at += 1) {
    if (items.length === 1 || seen.size >= 2) {
      return at;
    }
  }

  return items.length + 1;
}
