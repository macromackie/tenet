export function Panel(props: { open: boolean; title: string }) {
  if (!props.open) return null;

  return <section>{props.title}</section>;
}
