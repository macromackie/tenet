import { useEffect, useRef } from 'react';
import type { Chart } from './chart';

export function PriceChart({ points }: { points: readonly number[] }) {
  const chart = useRef<Chart | null>(null);

  useEffect(() => {
    chart.current?.setData(points);
    chart.current?.setTitle(`${points.length} prices`);
  }, [points]);

  return <canvas />;
}
