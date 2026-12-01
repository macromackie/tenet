const THEME_KEY = 'theme';

export function saveTheme(theme: 'dark' | 'light'): void {
  window.localStorage.setItem(THEME_KEY, theme);
}

export async function readAccount(): Promise<Response> {
  return fetch('/api/account', { credentials: 'same-origin' });
}
