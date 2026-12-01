export function withTag(tags: readonly string[], tag: string): readonly string[] {
  const next = [...tags];

  next.push(tag);

  return next;
}

export function withDefaults(options: { readonly retries?: number }): { readonly retries: number } {
  return { ...options, retries: options.retries ?? 3 };
}
