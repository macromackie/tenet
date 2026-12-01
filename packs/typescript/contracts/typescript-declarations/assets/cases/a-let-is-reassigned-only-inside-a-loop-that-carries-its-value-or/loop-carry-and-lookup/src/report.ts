const LABELS: Readonly<Record<string, string>> = { error: 'Failed', ok: 'Passed' };

export function report(statuses: readonly string[]): string {
  let failed = 0;
  let line = '';

  for (const status of statuses) {
    line += LABELS[status] ?? 'Unknown';
  }

  statuses.forEach((status) => {
    failed += status === 'error' ? 1 : 0;
  });

  return `${line}:${failed}`;
}
