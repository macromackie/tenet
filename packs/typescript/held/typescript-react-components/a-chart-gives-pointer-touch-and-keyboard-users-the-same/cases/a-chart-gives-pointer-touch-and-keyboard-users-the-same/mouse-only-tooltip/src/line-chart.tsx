import { useState } from 'react';

type LineChartProps = { readonly values: readonly number[] };

export function LineChart({ values }: LineChartProps) {
  const [hover, setHover] = useState<number | null>(null);

  return (
    <svg onMouseLeave={() => setHover(null)} onMouseMove={(event) => setHover(Math.round((event.nativeEvent.offsetX / event.currentTarget.clientWidth) * (values.length - 1)))}>
      {hover === null ? null : <circle cx={hover * 10} cy={values[hover]} r={3} />}
    </svg>
  );
}
