export type Options = { readonly retries?: number };

export function readRetries(options: Options): number {
  return options.retries || 3;
}
