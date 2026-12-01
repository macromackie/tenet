type OrderListFields = { readonly status: string; readonly cursor?: string };

export const orderList = ({ status, cursor }: OrderListFields): string => {
  const query = new URLSearchParams({ status });

  if (cursor !== undefined) {
    query.set('cursor', cursor);
  }

  return `/api/orders?${query}`;
};
