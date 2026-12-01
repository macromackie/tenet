import { useEffect } from 'react';

export function SaveButton({ onSave }: { readonly onSave: () => void }) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 's' && event.metaKey) {
        event.preventDefault();
        onSave();
      }
    };

    document.addEventListener('keydown', onKey);

    return () => document.removeEventListener('keydown', onKey);
  }, [onSave]);

  return (
    <button type="button" onClick={onSave}>
      Save <kbd>Cmd+S</kbd>
    </button>
  );
}
