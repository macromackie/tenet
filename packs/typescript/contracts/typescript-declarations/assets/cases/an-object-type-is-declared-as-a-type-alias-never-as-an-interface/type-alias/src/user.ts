export type User = { readonly id: string; readonly name: string };
export type Admin = User & { readonly level: number };
