export async function loadOrder(id: string): Promise<unknown> {
  const response = await fetch(`/api/orders/${id}`);

  return response.json();
}
