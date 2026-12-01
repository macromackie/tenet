export function drop(ids: readonly string[], cache: Map<string, string>): void {
  ids.map((id) => {
    cache.delete(id);
  });
}
