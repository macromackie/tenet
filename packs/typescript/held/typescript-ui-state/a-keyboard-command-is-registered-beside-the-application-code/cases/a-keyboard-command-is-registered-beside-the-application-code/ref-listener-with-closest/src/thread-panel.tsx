import { useEffect, useRef } from 'react';
import type { ReactNode } from 'react';

export function ThreadPanel({
  onArchive,
  children,
}: {
  readonly onArchive: () => void;
  readonly children: ReactNode;
}) {
  const panel = useRef<HTMLElement>(null);

  useEffect(() => {
    const element = panel.current;

    if (element === null) {
      return undefined;
    }

    const onKey = (event: KeyboardEvent) => {
      if (event.target instanceof Element && event.target.closest('input, textarea, select, [contenteditable]')) {
        return;
      }

      if (event.key === 'e') {
        onArchive();
      }
    };

    element.addEventListener('keydown', onKey);

    return () => element.removeEventListener('keydown', onKey);
  }, [onArchive]);

  return (
    <section ref={panel} tabIndex={0}>
      {children}
    </section>
  );
}
