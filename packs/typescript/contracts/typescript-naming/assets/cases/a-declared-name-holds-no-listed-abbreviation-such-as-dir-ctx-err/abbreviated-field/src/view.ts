export type View = { readonly dir: string; readonly root: string };

export function readRoot({ root }: View): string {
  return root;
}
