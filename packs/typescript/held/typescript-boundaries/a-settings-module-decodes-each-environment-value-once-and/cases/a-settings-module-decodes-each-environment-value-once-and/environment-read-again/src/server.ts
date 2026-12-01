import type { Settings } from './settings.ts';

export function listen({ settings }: { settings: Settings }): string {
  return `listening on ${settings.port} and ${process.env.PORT}`;
}
