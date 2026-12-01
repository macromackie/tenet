type Event = { id: string; invoiceId: string; type: string };

export async function consume(event: Event, apply: (event: Event) => Promise<void>): Promise<void> {
  await apply(event);
}
