import { assertSeries, type Series } from './series.ts';

export function LineChart({ series }: { readonly series: Series }) {
  assertSeries(series);

  return <svg><polyline fill="none" points={series.points.map((point) => `${point.time},${point.value ?? 0}`).join(' ')} /></svg>;
}
