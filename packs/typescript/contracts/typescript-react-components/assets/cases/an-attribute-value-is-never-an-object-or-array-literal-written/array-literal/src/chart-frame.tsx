export function ChartFrame({ max }: { readonly max: number }) {
  return <Frame ticks={[0, max / 2, max]} />;
}

declare function Frame(props: { readonly ticks: readonly number[] }): JSX.Element;
