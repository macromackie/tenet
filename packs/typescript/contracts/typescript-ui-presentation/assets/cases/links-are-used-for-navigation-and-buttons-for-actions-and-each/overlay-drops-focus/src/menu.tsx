import { useState } from 'react';

const OPEN = 'Menu';
const CLOSE = 'Close';

export function Menu({ onDelete }: { readonly onDelete: () => void }) {
  const [open, setOpen] = useState(false);

  return (
    <div>
      <button onClick={() => setOpen(true)} type="button">{OPEN}</button>
      {open ? <dialog open><button onClick={() => setOpen(false)} type="button">{CLOSE}</button><button onClick={onDelete} type="button">{CLOSE}</button></dialog> : null}
    </div>
  );
}
