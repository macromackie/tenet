export type Theme = { readonly size: 'large' | 'small'; readonly tone: 'dark' | 'light' };

export const FALLBACK_THEME: Theme = { size: 'small', tone: 'light' };

export function applyTheme(theme: Theme): string {
  return `${theme.tone}-${theme.size}`;
}
