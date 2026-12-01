export type Options = { label?: string; port?: number };

export function read(options: Options): { label: string; port: number } {
  const port = options.port || 8080;
  const label = options.label ?? 'untitled';

  return { label, port };
}
