export function loadInvoices(text: string) {
  return text
    .split('\n')
    .slice(1)
    .map((line) => {
      const [id, total] = line.split(',');
      return { id, total: Number(total) };
    });
}
