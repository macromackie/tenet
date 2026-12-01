import { SURFACE } from './tokens.ts';

export function Panel({ title }: { readonly title: string }) {
  return <section style={{ background: SURFACE, borderColor: 'var(--color-border)' }}>{title}</section>;
}
