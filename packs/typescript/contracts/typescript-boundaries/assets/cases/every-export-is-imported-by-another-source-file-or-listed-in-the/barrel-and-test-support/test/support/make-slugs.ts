export type MakeSlugsInput = { readonly count: number };

export function makeSlugs({ count }: MakeSlugsInput): readonly string[] {
  return Array.from({ length: count }, (_, index) => `page-${index}`);
}
