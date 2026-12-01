export type Options = { readonly retries?: number; readonly verbose?: boolean; readonly label?: string };

export function readOptions(options: Options) {
  return {
    retries: options.retries ?? 3,
    verbose: options.verbose ?? true,
    label: options.label ?? 'default',
  };
}
