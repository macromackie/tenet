export function readLimit(config: { limit: number }): number {
  const limit = config['limit'];

  return limit + 1;
}
