export function UnreadBadge({ unread }: { readonly unread: number | undefined }) {
  return <span className="badge">{unread ?? 0} unread</span>;
}
