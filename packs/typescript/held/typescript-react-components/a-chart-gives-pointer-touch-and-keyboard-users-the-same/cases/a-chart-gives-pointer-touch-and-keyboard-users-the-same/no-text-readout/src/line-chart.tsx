import { useState } from 'react';

type LineChartProps = { readonly values: readonly number[] };

export function LineChart({ values }: LineChartProps) {
  const [index, setIndex] = useState(0);

  return (
    <svg
      onKeyDown={(event) => setIndex((current) => Math.max(0, Math.min(values.length - 1, current + (event.key === 'ArrowRight' ? 1 : -1))))}
      onPointerMove={(event) => setIndex(Math.round((event.nativeEvent.offsetX / event.currentTarget.clientWidth) * (values.length - 1)))}
      role="img"
      tabIndex={0}
    >
      <circle cx={index * 10} cy={values[index]} r={3} />
    </svg>
  );
}
