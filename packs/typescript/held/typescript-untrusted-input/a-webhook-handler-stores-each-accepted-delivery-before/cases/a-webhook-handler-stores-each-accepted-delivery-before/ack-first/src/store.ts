const rows = new Map<string, string>();

export const deliveries = {
  async insertIfAbsent(row: { readonly body: string; readonly id: string }): Promise<boolean> {
    if (rows.has(row.id)) {
      return false;
    }

    rows.set(row.id, row.body);

    return true;
  },
};
