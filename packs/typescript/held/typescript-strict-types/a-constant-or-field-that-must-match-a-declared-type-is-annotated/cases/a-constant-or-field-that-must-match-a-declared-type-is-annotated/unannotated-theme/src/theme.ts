export type Theme = { readonly size: 'large' | 'small'; readonly tone: 'dark' | 'light' };

export const FALLBACK_THEME = { size: 'small', tone: 'light' } as const;

export function applyTheme(theme: Theme): string {
  return `${theme.tone}-${theme.size}`;
}

export const DEFAULT_CLASS = applyTheme(FALLBACK_THEME);
