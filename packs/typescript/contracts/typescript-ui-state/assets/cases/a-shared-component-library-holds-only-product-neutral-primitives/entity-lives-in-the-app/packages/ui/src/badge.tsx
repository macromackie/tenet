export function Badge({ label, tone }: { readonly label: string; readonly tone: 'neutral' | 'bad' }) {
  return <span className={`badge badge-${tone}`}>{label}</span>;
}
