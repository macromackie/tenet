type Bus = { publish(event: { id: string; messageId: string; text: string; type: string }): Promise<void> };

export async function recordMessage(bus: Bus, eventId: string, message: { id: string; text: string }): Promise<void> {
  await bus.publish({ id: eventId, messageId: message.id, text: message.text, type: 'message.posted' });
}
