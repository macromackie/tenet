type Tone = 'danger' | 'neutral' | 'success';

export function Badge({ count, text, tone }: { readonly count: number; readonly text: string; readonly tone: Tone }) {
  const style = { danger: 'badge-danger', neutral: 'badge-neutral', success: 'badge-success' }[tone];

  return <span className={count > 99 ? `${style} badge-wide` : style}>{text}</span>;
}
