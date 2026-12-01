export type Point = { readonly time: number; readonly value: number | null };
export type Series = { readonly name: string; readonly points: readonly Point[] };
