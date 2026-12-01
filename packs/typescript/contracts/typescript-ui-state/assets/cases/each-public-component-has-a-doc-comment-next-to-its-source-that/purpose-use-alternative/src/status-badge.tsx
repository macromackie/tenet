/**
 * A small colored label that names the state of one record, such as "Paid" or "Late".
 *
 * Use it beside a record's title in a list or header. For a message that needs the user's attention, use `Banner`
 * instead; a badge is never a button.
 */
export function StatusBadge({ label, tone }: { readonly label: string; readonly tone: 'good' | 'bad' }) {
  return <span className={`badge badge-${tone}`}>{label}</span>;
}
