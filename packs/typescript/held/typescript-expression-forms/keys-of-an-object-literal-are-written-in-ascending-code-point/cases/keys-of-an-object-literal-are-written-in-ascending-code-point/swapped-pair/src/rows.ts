declare function fetchRows(query: { limit: number; table: string }): string[];

export const rows = fetchRows({ table: 'invoices', limit: 20 });
