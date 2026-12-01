export function orderPath({ id }: { readonly id: string }): string {
  return `/api/orders/${id}`;
}
