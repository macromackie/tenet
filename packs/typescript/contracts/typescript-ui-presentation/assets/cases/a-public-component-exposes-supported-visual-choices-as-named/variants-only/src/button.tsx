import type { ReactNode } from 'react';

type ButtonProps = {
  readonly children: ReactNode;
  readonly onClick: () => void;
  readonly size?: 'md' | 'sm';
  readonly tone?: 'danger' | 'neutral';
};

export function Button({ children, onClick, size = 'md', tone = 'neutral' }: ButtonProps) {
  return <button className={`button button-${tone} button-${size}`} onClick={onClick} type="button">{children}</button>;
}
