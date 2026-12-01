import type { Settings } from './settings.ts';

export function listen({ settings }: { settings: Settings }): string {
  return `listening on ${settings.port} for ${settings.dbUrl}`;
}
