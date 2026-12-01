export type Database = { readonly query: (sql: string, values: readonly string[]) => Promise<readonly unknown[]> };
