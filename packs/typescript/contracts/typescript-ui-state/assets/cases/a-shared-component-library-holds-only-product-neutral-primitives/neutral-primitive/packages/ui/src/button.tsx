import type { ReactNode } from 'react';

export function Button({
  children,
  onClick,
}: {
  readonly children: ReactNode;
  readonly onClick: () => void;
}) {
  return (
    <button type="button" className="button" onClick={onClick}>
      {children}
    </button>
  );
}
