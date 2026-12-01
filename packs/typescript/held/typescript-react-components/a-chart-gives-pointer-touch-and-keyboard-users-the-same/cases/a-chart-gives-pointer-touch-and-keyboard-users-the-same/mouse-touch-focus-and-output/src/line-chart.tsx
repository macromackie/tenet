import { useState } from 'react';

type LineChartProps = { readonly values: readonly number[] };

export function LineChart({ values }: LineChartProps) {
  const [shown, setShown] = useState(0);
  const last = values.length - 1;
  const show = (at: number) => setShown(Math.max(0, Math.min(last, at)));
  const at = (x: number, width: number) => Math.round((x / width) * last);

  return (
    <div>
      <svg
        onKeyDown={(event) => show(event.key === 'Home' ? 0 : event.key === 'End' ? last : shown + (event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0))}
        onMouseMove={(event) => show(at(event.nativeEvent.offsetX, event.currentTarget.clientWidth))}
        onTouchMove={(event) => show(at(event.touches[0].clientX, event.currentTarget.clientWidth))}
        role="application"
        tabIndex={0}
      />
      <output>{values[shown]}</output>
    </div>
  );
}
