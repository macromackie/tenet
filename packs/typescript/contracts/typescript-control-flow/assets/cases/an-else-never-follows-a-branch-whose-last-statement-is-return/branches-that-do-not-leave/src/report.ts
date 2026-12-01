export function report(values: readonly number[], verbose: boolean): string[] {
  const lines: string[] = [];

  if (verbose) {
    const format = (value: number): string => {
      return `n=${value}`;
    };

    lines.push(...values.map(format));
  } else {
    lines.push(String(values.length));
  }

  if (values.length > 0) {
    if (verbose) {
      return lines;
    }
  } else {
    lines.push('none');
  }

  return lines;
}
