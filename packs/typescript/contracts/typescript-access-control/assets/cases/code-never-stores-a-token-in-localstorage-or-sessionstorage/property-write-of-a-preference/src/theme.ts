export function saveTheme(theme: 'dark' | 'light'): void {
  localStorage['theme'] = theme;
}

export async function readAccount(): Promise<Response> {
  return fetch('/api/account', { credentials: 'same-origin' });
}
