import type { ReactNode } from 'react';

type ButtonProps = {
  readonly children: ReactNode;
  readonly className?: string;
  readonly onClick: () => void;
  readonly tone?: 'danger' | 'neutral';
};

export function Button({ children, className = '', onClick, tone = 'neutral' }: ButtonProps) {
  return <button className={`button button-${tone} ${className}`} onClick={onClick} type="button">{children}</button>;
}
