import { assertSeries, type Series } from './series.ts';

export function LineChart({ series }: { readonly series: Series }) {
  assertSeries(series);

  const runs: string[] = [];
  let current: string[] = [];

  for (const point of series.points) {
    if (point.value === null) {
      runs.push(current.join(' '));
      current = [];
    } else {
      current.push(`${point.time},${point.value}`);
    }
  }

  runs.push(current.join(' '));

  return <svg>{runs.filter((run) => run !== '').map((run) => <polyline fill="none" key={run} points={run} />)}</svg>;
}
