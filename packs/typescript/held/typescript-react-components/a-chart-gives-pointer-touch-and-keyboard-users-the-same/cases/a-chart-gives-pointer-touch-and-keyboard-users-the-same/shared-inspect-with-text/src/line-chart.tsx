import { useState } from 'react';

type LineChartProps = { readonly label: string; readonly values: readonly number[] };

export function LineChart({ label, values }: LineChartProps) {
  const [index, setIndex] = useState(values.length - 1);

  function inspect(next: number) {
    setIndex(Math.min(values.length - 1, Math.max(0, next)));
  }

  return (
    <figure>
      <svg
        aria-label={label}
        onKeyDown={(event) => inspect(index + (event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0))}
        onPointerMove={(event) => inspect(Math.round((event.nativeEvent.offsetX / event.currentTarget.clientWidth) * (values.length - 1)))}
        role="img"
        tabIndex={0}
      />
      <figcaption aria-live="polite">{`${label}: ${values[index]}`}</figcaption>
    </figure>
  );
}
