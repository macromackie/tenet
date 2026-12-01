type Tone = 'danger' | 'neutral' | 'success';

function toneStyle(tone: Tone): string {
  switch (tone) {
    case 'danger':
      return 'badge-danger';
    case 'success':
      return 'badge-success';
    default:
      return 'badge-neutral';
  }
}

export function Badge({ text, tone }: { readonly text: string; readonly tone: Tone }) {
  return <span className={toneStyle(tone)}>{text}</span>;
}
