export function discount(total: number, member: boolean): number {
  if (!member) {
    return 0;
  } else {
    return total * 0.1;
  }
}
