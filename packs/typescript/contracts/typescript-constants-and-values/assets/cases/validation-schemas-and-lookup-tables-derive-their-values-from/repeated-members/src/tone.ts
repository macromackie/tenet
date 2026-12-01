export const Tone = {
  Danger: 'danger',
  Neutral: 'neutral',
  Success: 'success',
} as const;

const TONES: readonly string[] = ['danger', 'neutral'];

export function isTone(value: string): boolean {
  return TONES.includes(value);
}
