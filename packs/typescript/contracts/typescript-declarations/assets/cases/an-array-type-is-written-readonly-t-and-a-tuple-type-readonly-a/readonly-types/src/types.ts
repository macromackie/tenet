export type Names = readonly string[];
export type Pair = readonly [number, number];
export type Grid = readonly (readonly number[])[];
export type Index = ReadonlyMap<string, readonly string[]>;

export function first(names: Names): string | undefined {
  return names[0];
}
