import type { ComponentProps } from 'react';

type ButtonProps = Omit<ComponentProps<'button'>, 'className' | 'style'> & {
  readonly tone?: 'danger' | 'neutral';
};

export function Button({ tone = 'neutral', ...native }: ButtonProps) {
  return <button {...native} className={`button button-${tone}`} type="button" />;
}
