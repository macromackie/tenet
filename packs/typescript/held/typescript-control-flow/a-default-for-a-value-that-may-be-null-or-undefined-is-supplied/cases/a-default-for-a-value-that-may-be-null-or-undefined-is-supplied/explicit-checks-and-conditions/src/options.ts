export type Options = { label?: string; port?: number };

export function read(options: Options): { label: string; port: number } {
  const port = options.port === undefined ? 8080 : options.port;
  const label = options.label === undefined ? 'untitled' : options.label;

  if (label === '' || port === 0) {
    return { label: 'untitled', port: 8080 };
  }

  return { label, port };
}
