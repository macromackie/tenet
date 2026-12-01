export type User = {
  readonly id: string;
  readonly meta: { readonly createdAt: Date };
};

export async function load(id: string): Promise<{ readonly id: string; readonly name: string }> {
  return { id, name: id };
}
