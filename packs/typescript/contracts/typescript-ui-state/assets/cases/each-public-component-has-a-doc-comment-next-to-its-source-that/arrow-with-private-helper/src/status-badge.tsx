const Dot = ({ tone }: { readonly tone: string }) => <i className={`dot dot-${tone}`} />;

/**
 * Names the state of one record with a colored dot and a word, such as "Paid" or "Late".
 *
 * Reach for it next to a record's title in a list or header. When the state needs an action from the user, show
 * `Banner` instead; this label cannot be clicked.
 */
export const StatusBadge = ({ label, tone }: { readonly label: string; readonly tone: 'good' | 'bad' }) => (
  <span>
    <Dot tone={tone} />
    {label}
  </span>
);
