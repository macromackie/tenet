export function applyDefaults(options: { retries?: number }): void {
  options.retries = options.retries ?? 3;
}
