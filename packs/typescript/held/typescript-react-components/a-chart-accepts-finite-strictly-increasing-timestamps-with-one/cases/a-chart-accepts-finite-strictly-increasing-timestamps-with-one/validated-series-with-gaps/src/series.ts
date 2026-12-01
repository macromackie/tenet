export type Point = { readonly time: number; readonly value: number | null };
export type Series = { readonly name: string; readonly points: readonly Point[] };

export function assertSeries(series: Series): void {
  let previous = Number.NEGATIVE_INFINITY;

  for (const point of series.points) {
    if (!Number.isFinite(point.time) || point.time <= previous) {
      throw new Error(`${series.name}: time ${point.time} is not finite and strictly after ${previous}`);
    }

    previous = point.time;
  }
}
