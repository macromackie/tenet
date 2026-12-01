export const ROUTES = { home: '/', invoices: '/invoices' } as const satisfies Record<string, string>;

export type HomePath = typeof ROUTES.home;

export const HOME: HomePath = ROUTES.home;
