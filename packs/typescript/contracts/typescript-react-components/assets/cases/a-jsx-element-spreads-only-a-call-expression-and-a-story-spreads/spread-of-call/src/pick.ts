export function pickLinkProps({ href, label }: { readonly href: string; readonly label: string }) {
  return { 'aria-label': label, href };
}
