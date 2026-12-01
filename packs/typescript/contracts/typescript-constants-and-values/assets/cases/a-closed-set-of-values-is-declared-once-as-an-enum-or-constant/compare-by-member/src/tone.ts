export const Tone = {
  Danger: 'danger',
  Neutral: 'neutral',
} as const;

export type Tone = (typeof Tone)[keyof typeof Tone];

export function isDanger(tone: Tone): boolean {
  return tone === Tone.Danger;
}
