export function readInvoiceId(text: string): string | undefined {
  return text.match(/^[A-Z]{2}-\d{4}-[0-9a-f]{8}$/u)?.[0];
}
