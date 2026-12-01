import { useRef, useState } from 'react';

const OPEN = 'Menu';
const CLOSE = 'Close';

export function Menu({ onDelete }: { readonly onDelete: () => void }) {
  const invoker = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);

  function onClose() {
    setOpen(false);
    invoker.current?.focus();
  }

  return (
    <div>
      <button onClick={() => setOpen(true)} ref={invoker} type="button">{OPEN}</button>
      {open ? <dialog open><button onClick={onClose} type="button">{CLOSE}</button><button onClick={onDelete} type="button">{CLOSE}</button></dialog> : null}
    </div>
  );
}
