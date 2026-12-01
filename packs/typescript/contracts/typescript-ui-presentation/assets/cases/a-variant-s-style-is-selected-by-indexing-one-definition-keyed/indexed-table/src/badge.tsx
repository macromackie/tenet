type Tone = 'danger' | 'neutral' | 'success';

const TONE_STYLES: Record<Tone, string> = {
  danger: 'badge-danger',
  neutral: 'badge-neutral',
  success: 'badge-success',
};

export function Badge({ loading, text, tone }: { readonly loading: boolean; readonly text: string; readonly tone: Tone }) {
  return <span className={loading ? 'badge-loading' : TONE_STYLES[tone]}>{text}</span>;
}
