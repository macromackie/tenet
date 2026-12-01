import type { Chart } from 'chart.js';
import { useRef } from 'react';

export type TrendChartProps = {
  readonly title: string;
  readonly values: readonly number[];
};

export function TrendChart({ title, values }: TrendChartProps) {
  const chart = useRef<Chart | null>(null);

  return <figure aria-label={title} data-ready={chart.current !== null}>{values.length}</figure>;
}
