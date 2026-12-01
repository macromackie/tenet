export function formatTotal(total: number): string {
  return total.toFixed(2);
}

export const formatDate = (date: Date): string => date.toISOString().slice(0, 10);
