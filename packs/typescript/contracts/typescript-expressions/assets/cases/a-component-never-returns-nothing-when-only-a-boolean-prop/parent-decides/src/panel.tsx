export function Panel({ title }: { title: string }) {
  return <section>{title}</section>;
}

export function Page({ isVisible }: { isVisible: boolean }) {
  return <main>{isVisible && <Panel title="Orders" />}</main>;
}
