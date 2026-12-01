import { useMemo } from 'react';

export function ChartFrame({ max }: { readonly max: number }) {
  const ticks = useMemo(() => [0, max / 2, max], [max]);

  return <Frame bounds={clamp({ max, min: 0 })} ticks={ticks} title={String([max].length)} />;
}

declare function clamp(range: { readonly max: number; readonly min: number }): number;
declare function Frame(props: { readonly bounds: number; readonly ticks: readonly number[]; readonly title: string }): JSX.Element;
