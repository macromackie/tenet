export type Mode = 'read' | 'write';

export function fill(values: number[], labels: Record<Mode, string>, mode: Mode, settings: { timeout: number }): void {
  for (let at = 0; at < values.length; at += 1) {
    values[at] = at * 2;
  }

  labels[mode] = mode.toUpperCase();
  settings.timeout = 5;
}
