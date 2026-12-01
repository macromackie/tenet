declare function readRows(): Promise<string[]>;
declare function inner(): Generator<number, number[], number>;

export async function firstRow(): Promise<string | undefined> {
  return (await readRows())[0];
}

export function* outer(): Generator<number, number, number> {
  return (yield* inner()).length;
}
