export type Options = { readonly verbose?: boolean; readonly label?: string };

export function readOptions(options: Options) {
  let verbose = true;
  let label = 'default';

  if (options.verbose) {
    verbose = options.verbose;
  }

  if (options.label) {
    label = options.label;
  }

  return { label, verbose };
}
