import { SAVE, formatBinding, matches } from './bindings';
import { useEffect } from 'react';

export function SaveButton({ onSave }: { readonly onSave: () => void }) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (matches(SAVE, event)) {
        event.preventDefault();
        onSave();
      }
    };

    document.addEventListener('keydown', onKey);

    return () => document.removeEventListener('keydown', onKey);
  }, [onSave]);

  return (
    <button type="button" onClick={onSave}>
      Save <kbd>{formatBinding(SAVE)}</kbd>
    </button>
  );
}
