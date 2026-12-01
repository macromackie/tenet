const Status = { Closed: 'closed', Open: 'open', Pending: 'pending' } as const;

export function label(state: string): string {
  let text = 'unknown';

  if (Status.Open == state) {
    text = 'Open';
  } else if (Status.Closed == state) {
    text = 'Closed';
  }

  return text;
}
