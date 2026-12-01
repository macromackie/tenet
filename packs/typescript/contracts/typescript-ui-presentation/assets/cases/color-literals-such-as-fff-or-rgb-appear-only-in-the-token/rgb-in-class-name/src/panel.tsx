export function Panel({ title }: { readonly title: string }) {
  return <section className="border-[rgba(22,22,22,0.45)]">{title}</section>;
}
