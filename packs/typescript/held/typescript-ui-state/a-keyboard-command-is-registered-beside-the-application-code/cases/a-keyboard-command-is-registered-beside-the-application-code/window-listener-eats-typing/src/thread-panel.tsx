import { useEffect } from 'react';

export function ThreadPanel({ onArchive }: { readonly onArchive: () => void }) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'e') {
        onArchive();
      }
    };

    window.addEventListener('keydown', onKey);

    return () => window.removeEventListener('keydown', onKey);
  }, [onArchive]);

  return (
    <section>
      <input placeholder="Reply" />
    </section>
  );
}
