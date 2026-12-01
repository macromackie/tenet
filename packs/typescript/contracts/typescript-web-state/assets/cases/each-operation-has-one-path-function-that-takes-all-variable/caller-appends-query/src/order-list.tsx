import { orderList } from './orders-paths';

export async function loadOrders(status: string): Promise<unknown> {
  const response = await fetch(`${orderList()}?status=${encodeURIComponent(status)}`);

  return response.json();
}
