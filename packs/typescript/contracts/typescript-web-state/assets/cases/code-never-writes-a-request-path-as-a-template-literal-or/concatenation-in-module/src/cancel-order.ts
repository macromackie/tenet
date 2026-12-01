export async function cancelOrder(id: string): Promise<void> {
  await fetch('/api/orders/' + id + '/cancel', { method: 'POST' });
}
