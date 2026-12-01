export const Tone = {
  Danger: 'danger',
  Neutral: 'neutral',
} as const;

export type Tone = (typeof Tone)[keyof typeof Tone];

export const TONE_ICONS: Readonly<Record<Tone, string>> = {
  [Tone.Danger]: 'alert',
  [Tone.Neutral]: 'info',
};
