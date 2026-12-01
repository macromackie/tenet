import { orderList } from './orders-paths';

export async function loadOrders(status: string, cursor?: string): Promise<unknown> {
  const response = await fetch(orderList({ status, cursor }));

  return response.json();
}
