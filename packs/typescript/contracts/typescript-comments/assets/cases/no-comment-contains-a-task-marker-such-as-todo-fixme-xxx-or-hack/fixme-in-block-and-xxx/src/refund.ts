/* FIXME(ana): rounding is wrong for negative amounts */
export function refund(amount: number): number {
  const fee = 2; // XXX remove after launch

  return amount - fee;
}
