import type { ChartData } from 'chart.js';

export type TrendChartProps = {
  readonly data: ChartData<'line'>;
  readonly title: string;
};

export function TrendChart({ data, title }: TrendChartProps) {
  return <figure aria-label={title}>{data.datasets.length}</figure>;
}
