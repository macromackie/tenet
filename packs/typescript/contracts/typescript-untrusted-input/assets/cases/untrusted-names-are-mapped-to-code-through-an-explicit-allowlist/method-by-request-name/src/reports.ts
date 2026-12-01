type Service = Record<string, (...args: unknown[]) => unknown>;

export function handle(service: Service, body: { readonly method: string; readonly args: unknown[] }): unknown {
  return service[body.method]!(...body.args);
}
