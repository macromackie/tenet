export function isOverdue({ dueDay, today }: { dueDay: number; today: number }): boolean {
  return today > dueDay;
}

export async function hasOpenRefunds({ count }: { count: Promise<number> }): Promise<boolean> {
  return (await count) > 0;
}
