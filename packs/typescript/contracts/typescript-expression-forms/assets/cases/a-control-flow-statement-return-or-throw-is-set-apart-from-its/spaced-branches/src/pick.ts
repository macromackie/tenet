export function pick(items: string[], limit: number): string[] {
  const picked: string[] = [];

  for (const item of items) {
    if (picked.length === limit) {
      break;
    }

    picked.push(item);
  }

  return picked;
}
