export type TrendPoint = { readonly time: number; readonly value: number };

export type TrendChartProps = {
  readonly onSelect: (point: TrendPoint) => void;
  readonly points: readonly TrendPoint[];
};

export function TrendChart({ onSelect, points }: TrendChartProps) {
  return <ol>{points.map((point) => <li key={point.time}><button onClick={() => onSelect(point)} type="button">{point.value}</button></li>)}</ol>;
}
