type Tone = 'danger' | 'neutral' | 'success';

export function Badge({ text, tone }: { readonly text: string; readonly tone: Tone }) {
  return <span className={tone === 'danger' ? 'badge-danger' : tone === 'success' ? 'badge-success' : 'badge-neutral'}>{text}</span>;
}
