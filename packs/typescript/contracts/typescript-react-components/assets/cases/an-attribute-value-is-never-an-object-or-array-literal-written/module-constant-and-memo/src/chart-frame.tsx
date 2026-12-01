import { useMemo } from 'react';

const FRAME_STYLE = { height: 120, width: 240 };

export function ChartFrame({ values }: { readonly values: readonly number[] }) {
  const ticks = useMemo(() => values.map((value) => value * 2), [values]);

  return <Frame style={FRAME_STYLE} ticks={ticks} />;
}

declare function Frame(props: { readonly style: object; readonly ticks: readonly number[] }): JSX.Element;
