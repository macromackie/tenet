export type Price = { readonly cents: number };

export function readPrice(cents: number): string {
  return `${cents}`;
}
