export const Tone = {
  Danger: 'danger',
  Neutral: 'neutral',
} as const;

export type Tone = (typeof Tone)[keyof typeof Tone];

export function readIcon(tone: Tone): string {
  switch (tone) {
    case Tone.Danger:
      return 'alert';
    case Tone.Neutral:
      return 'info';
  }
}
