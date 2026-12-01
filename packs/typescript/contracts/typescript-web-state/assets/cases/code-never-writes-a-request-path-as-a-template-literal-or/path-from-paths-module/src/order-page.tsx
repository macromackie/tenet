import { orderPath } from './orders-paths';

export async function loadOrder(id: string): Promise<unknown> {
  const response = await fetch(orderPath({ id }));

  return response.json();
}
