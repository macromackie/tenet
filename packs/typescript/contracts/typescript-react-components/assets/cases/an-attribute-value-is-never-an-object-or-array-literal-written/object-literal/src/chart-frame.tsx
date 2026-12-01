export function ChartFrame({ width }: { readonly width: number }) {
  return <Frame style={{ height: 120, width }} />;
}

declare function Frame(props: { readonly style: object }): JSX.Element;
