import type { Series } from './series.ts';

export function LineChart({ series }: { readonly series: Series }) {
  let last = -Infinity;
  let path = '';
  let pen = 'M';

  for (const { time, value } of series.points) {
    if (!(Number.isFinite(time) && time > last)) {
      throw new RangeError(`${series.name} has an out-of-order or non-finite time`);
    }

    last = time;

    if (value === null) {
      pen = 'M';
    } else {
      path += `${pen}${time} ${value} `;
      pen = 'L';
    }
  }

  return <svg><path d={path} fill="none" /></svg>;
}
