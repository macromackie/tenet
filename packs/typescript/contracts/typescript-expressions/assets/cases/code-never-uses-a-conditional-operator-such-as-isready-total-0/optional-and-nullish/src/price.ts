export interface Options {
  retries?: number;
  label: string | undefined;
}

export function readRetries(options?: Options, hook?: () => number): number {
  const base = options?.retries ?? 3;
  const extra = hook?.() ?? 0;
  const first = [base][0]?.toFixed(0);

  return base + extra + Number(first);
}

export const HELP = 'Is this the right order?';
export const PATTERN = /colou?r/u;

export function fill(options: Options): void {
  options.label ??= 'none';
}
