export function build(base: Record<string, number>, key: string) {
  const { zulu, alpha } = base;

  return {
    zeta: zulu,
    ...base,
    alpha,
    [key]: 3,
    Beta: 4,
    gamma: 5,
  };
}
