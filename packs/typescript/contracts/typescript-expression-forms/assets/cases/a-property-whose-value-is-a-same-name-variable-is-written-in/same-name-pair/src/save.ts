declare const store: { save(record: { invoice: string }): void };

export function save(invoice: string): void {
  store.save({ invoice: invoice });
}
