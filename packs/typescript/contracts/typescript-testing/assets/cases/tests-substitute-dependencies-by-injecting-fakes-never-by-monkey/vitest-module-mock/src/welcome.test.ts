import { expect, test, vi } from 'vitest';
import { sendWelcome } from './welcome.ts';

vi.mock('./mailer.ts', () => ({
  sendEmail: vi.fn(async () => undefined),
}));

test('sends a welcome message', async () => {
  await expect(sendWelcome('ada@example.test')).resolves.toBeUndefined();
});
