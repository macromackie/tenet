export function describeInvoice(customer: string, cents: number, currency: string, due: Date): string {
  return `${customer}: ${cents} ${currency} by ${due.toISOString()}`;
}
