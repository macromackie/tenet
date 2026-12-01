import { formatPrice } from '../src/index.ts';

export function CartTotal({ cents }: { readonly cents: number }) {
  return <p>{formatPrice(cents)}</p>;
}
