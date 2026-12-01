export type Principal = { readonly id: string };

export type GrantStore = { readonly allows: (input: { action: string; principalId: string }) => Promise<boolean> };
