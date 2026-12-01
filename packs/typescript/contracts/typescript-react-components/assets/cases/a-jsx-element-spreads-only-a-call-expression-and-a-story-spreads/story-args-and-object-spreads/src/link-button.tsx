export function LinkButton({ href, label }: { readonly href: string; readonly label: string }) {
  return <a href={href}>{label}</a>;
}
