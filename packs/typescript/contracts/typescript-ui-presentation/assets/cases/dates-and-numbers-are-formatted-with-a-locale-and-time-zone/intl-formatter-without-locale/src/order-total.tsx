const MONEY = new Intl.NumberFormat();

export function OrderTotal({ total }: { readonly total: number }) {
  return <p>{MONEY.format(total)}</p>;
}
