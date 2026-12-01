// The mode is one of "fast", "safe" or "off".
export let mode: string = 'safe';

export function setMode(next: string): void {
  mode = next;
}
