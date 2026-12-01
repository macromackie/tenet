import { useEffect, useRef, useState } from 'react';

const OPEN = 'Menu';
const CLOSE = 'Close';

export function Menu() {
  const trigger = useRef<HTMLButtonElement>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const invoker = trigger.current;

    return () => invoker?.focus();
  }, [open]);

  return (
    <div>
      <button onClick={() => setOpen(true)} ref={trigger} type="button">{OPEN}</button>
      {open ? <dialog open><button onClick={() => setOpen(false)} type="button">{CLOSE}</button></dialog> : null}
    </div>
  );
}
