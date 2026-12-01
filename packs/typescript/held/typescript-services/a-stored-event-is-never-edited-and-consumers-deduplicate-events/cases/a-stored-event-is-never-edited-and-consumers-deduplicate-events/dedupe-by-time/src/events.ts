type Event = { id: string; occurredAt: string; type: string };

const seen = new Set<string>();

export async function consume(event: Event, apply: (event: Event) => Promise<void>): Promise<void> {
  const signature = `${event.type}@${event.occurredAt}`;

  if (seen.has(signature)) {
    return;
  }

  seen.add(signature);

  await apply(event);
}
