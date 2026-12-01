export type Point = { readonly time: number; readonly value: number | null };
export type Series = { readonly name: string; readonly points: readonly Point[] };

export function assertSeries(series: Series): void {
  series.points.reduce((previous, point) => {
    if (!Number.isFinite(point.time) || point.time <= previous) {
      throw new Error(`${series.name}: bad timestamp ${point.time}`);
    }

    return point.time;
  }, Number.NEGATIVE_INFINITY);
}
