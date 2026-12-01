import type { MouseEvent } from 'react';

export function OrderRow({ id, navigate }: { readonly id: string; readonly navigate: (to: string) => void }) {
  const to = `/orders/${id}`;

  function follow(event: MouseEvent<HTMLAnchorElement>) {
    const isPlain = event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey;

    if (isPlain && !event.defaultPrevented && event.currentTarget.target === '' && !event.currentTarget.hasAttribute('download')) {
      event.preventDefault();
      navigate(to);
    }
  }

  return (
    <li>
      <a href={to} onClick={follow}>
        Order {id}
      </a>
    </li>
  );
}
