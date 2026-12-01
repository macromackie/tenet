type Id = string | number;
type Named = { name: string } & { id: Id };

export const groups = new Map<string, Array<Array<Id>>>();
export const pattern = /a|b&c/v;
export const text = 'a | b & c';

export function pick(value: Id | undefined, fallback: Named): Id {
  return value ?? fallback.id;
}
