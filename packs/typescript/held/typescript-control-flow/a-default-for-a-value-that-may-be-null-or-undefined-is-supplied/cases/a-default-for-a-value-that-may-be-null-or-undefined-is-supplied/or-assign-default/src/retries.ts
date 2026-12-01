export type Settings = { retries?: number };

export function withRetries(settings: Settings): number {
  settings.retries ||= 3;

  return settings.retries;
}
