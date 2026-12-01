export const Tone = {
  Danger: 'danger',
  Neutral: 'neutral',
} as const;

const TONES: readonly string[] = Object.values(Tone);

export function isTone(value: string): boolean {
  return TONES.includes(value);
}
