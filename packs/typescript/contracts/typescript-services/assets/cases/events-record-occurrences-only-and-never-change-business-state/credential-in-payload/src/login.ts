type Bus = { publish(event: { id: string; sessionToken: string; type: string; userId: string }): Promise<void> };

export async function recordLogin(bus: Bus, eventId: string, user: { id: string; sessionToken: string }): Promise<void> {
  await bus.publish({ id: eventId, sessionToken: user.sessionToken, type: 'user.logged-in', userId: user.id });
}
