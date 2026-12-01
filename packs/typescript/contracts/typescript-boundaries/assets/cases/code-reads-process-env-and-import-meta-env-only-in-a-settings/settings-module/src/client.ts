import type { Settings } from './settings.ts';

export function fetchUsers({ settings }: { settings: Settings }): Promise<Response> {
  return fetch(`${settings.apiUrl}/users`);
}
