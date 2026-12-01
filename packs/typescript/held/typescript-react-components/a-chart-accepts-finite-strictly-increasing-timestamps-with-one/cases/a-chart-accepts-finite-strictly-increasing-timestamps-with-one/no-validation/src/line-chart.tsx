import type { Series } from './series.ts';

export function LineChart({ series }: { readonly series: Series }) {
  const points = series.points.filter((point) => point.value !== null).map((point) => `${point.time},${point.value}`);

  return <svg><polyline fill="none" points={points.join(' ')} /></svg>;
}
