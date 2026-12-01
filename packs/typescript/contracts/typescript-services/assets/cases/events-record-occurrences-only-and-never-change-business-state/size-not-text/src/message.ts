type Bus = { publish(event: { bodyLength: number; id: string; messageId: string; type: string }): Promise<void> };
type Metrics = { increment(name: string): void };

export async function recordMessage(bus: Bus, eventId: string, message: { body: string; id: string }): Promise<void> {
  await bus.publish({ bodyLength: message.body.length, id: eventId, messageId: message.id, type: 'message.posted' });
}

export function onMessagePosted(metrics: Metrics): void {
  metrics.increment('messages.posted');
}
