import type { CSSProperties } from 'react';

type BadgeProps = {
  readonly style?: CSSProperties;
  readonly text: string;
  readonly tone: 'danger' | 'neutral';
};

export function Badge({ style, text, tone }: BadgeProps) {
  return <span className={`badge badge-${tone}`} style={style}>{text}</span>;
}
