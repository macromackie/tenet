export function checkOverdue({ dueDay, today }: { dueDay: number; today: number }): boolean {
  return today > dueDay;
}
