export function discount(total: number, member: boolean): number {
  if (total < 0) {
    throw new Error('negative total');
  }

  if (!member) {
    return 0;
  }

  return total * 0.1;
}
