import type { ReactNode } from 'react';

export interface PanelProps {
  readonly children: ReactNode;
  readonly density?: string;
  readonly tone: string;
}

export function Panel({ children, density = 'regular', tone }: PanelProps) {
  return <section data-density={density} data-tone={tone}>{children}</section>;
}
