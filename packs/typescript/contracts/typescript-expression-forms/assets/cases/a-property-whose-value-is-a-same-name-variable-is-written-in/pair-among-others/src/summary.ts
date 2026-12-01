export function summary(id: string, total: number) {
  return { id, label: `invoice ${id}`, total: total };
}
