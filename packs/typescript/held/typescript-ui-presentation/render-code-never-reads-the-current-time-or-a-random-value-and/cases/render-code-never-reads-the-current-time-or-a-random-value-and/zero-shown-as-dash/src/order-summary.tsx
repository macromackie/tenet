const MISSING = '-';

export function OrderSummary({ count }: { readonly count?: number }) {
  return <p>{count ? count : MISSING}</p>;
}
