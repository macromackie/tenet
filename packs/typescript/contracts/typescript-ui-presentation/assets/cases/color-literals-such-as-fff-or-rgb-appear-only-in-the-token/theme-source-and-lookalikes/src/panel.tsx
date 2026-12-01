import { THEME } from './theme.tsx';

export function Panel({ issue }: { readonly issue: number }) {
  return (
    <section style={{ color: THEME.ink }}>
      <a href="#main-content">{`Issue #${issue}`}</a>
      <span title="Issue #123">&#169;</span>
    </section>
  );
}
