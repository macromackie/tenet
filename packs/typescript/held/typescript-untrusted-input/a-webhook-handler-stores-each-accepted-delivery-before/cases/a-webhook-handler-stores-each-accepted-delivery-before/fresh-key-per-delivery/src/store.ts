const rows = new Map<string, string>();

export const deliveries = {
  async insert(row: { readonly body: string; readonly id: string }): Promise<void> {
    rows.set(row.id, row.body);
  },
};
