import { mock } from 'bun:test';
import { sendWelcome } from './welcome.ts';

mock.module('./mailer.ts', () => ({
  sendEmail: async () => undefined,
}));

export async function runCheck(): Promise<void> {
  await sendWelcome('ada@example.test');
}
