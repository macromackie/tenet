export function read(order: { amount: number }, row: Record<string, number>, bucket: { size(): number }, field: string) {
  const total = order.amount;
  const value = row[field];
  const size = bucket.size();

  return total + value + size;
}
