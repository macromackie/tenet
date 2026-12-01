export class Invoices {
  describe(customer: string, cents: number, currency: string, due: Date): string {
    return `${customer}: ${cents} ${currency} by ${due.toISOString()}`;
  }
}

export const format = (left: string, right: string, separator: string, end: string): string => `${left}${separator}${right}${end}`;
