/** The status badge component. */
export function StatusBadge({ label, tone }: { readonly label: string; readonly tone: 'good' | 'bad' }) {
  return <span className={`badge badge-${tone}`}>{label}</span>;
}
