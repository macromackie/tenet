declare const verbose: boolean;

export function pick(index: number, ready: boolean, rows: string[]): string {
  if (index === 1 || index === 0) {
    return 'start';
  }

  if (ready && rows.length > 1) {
    return 'rows';
  }

  if (verbose) {
    return 'verbose';
  }

  for (;;) {
    if (rows.pop() === undefined) {
      return 'done';
    }
  }
}
