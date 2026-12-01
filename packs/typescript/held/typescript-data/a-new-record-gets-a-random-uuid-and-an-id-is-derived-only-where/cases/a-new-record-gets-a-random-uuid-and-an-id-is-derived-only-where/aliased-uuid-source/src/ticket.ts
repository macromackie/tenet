import { randomUUID as newId } from 'node:crypto';

export type Ticket = { id: string; title: string };

export function openTicket(title: string): Ticket {
  return { id: newId(), title };
}
