export type Tone = 'danger' | 'neutral';

export function isDanger(tone: Tone): boolean {
  return tone === 'danger';
}

export function readIcon(tone: Tone): string {
  return tone === 'danger' ? 'alert' : 'info';
}
