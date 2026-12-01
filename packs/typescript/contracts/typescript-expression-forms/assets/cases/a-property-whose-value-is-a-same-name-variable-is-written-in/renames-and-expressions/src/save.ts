declare const store: { save(record: Record<string, unknown>): void };
declare function invoiceKey(): string;

export function save(record: { invoice: string }, invoice: string | undefined): void {
  store.save({
    invoice: record.invoice,
    key: invoiceKey(),
    owner: invoice!,
    source: record,
  });
}
