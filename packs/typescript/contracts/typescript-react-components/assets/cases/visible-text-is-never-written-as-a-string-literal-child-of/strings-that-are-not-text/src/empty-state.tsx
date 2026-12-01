import { MESSAGES } from './messages.ts';

export function EmptyState({ count, shop }: { readonly count: number; readonly shop: string }) {
  return (
    <section className="empty" data-state="empty" role="status">
      <b>{count}</b>{' '}
      <span>{MESSAGES.orders}</span>
      <small>{shop}</small>
    </section>
  );
}
