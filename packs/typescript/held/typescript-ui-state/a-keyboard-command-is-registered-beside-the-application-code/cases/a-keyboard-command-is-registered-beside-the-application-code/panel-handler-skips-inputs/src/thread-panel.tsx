import type { KeyboardEvent, ReactNode } from 'react';

export function ThreadPanel({
  onArchive,
  children,
}: {
  readonly onArchive: () => void;
  readonly children: ReactNode;
}) {
  function handleKeyDown(event: KeyboardEvent<HTMLElement>) {
    const target = event.target as HTMLElement;

    if (target.matches('input, textarea, [contenteditable]')) {
      return;
    }

    if (event.key === 'e') {
      onArchive();
    }
  }

  return <section onKeyDown={handleKeyDown}>{children}</section>;
}
