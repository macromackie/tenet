import { expect, test, vi } from 'vitest';
import { sendWelcome } from './welcome.ts';

// Inject a callback instead of calling vi.mock on the mailer module.
test('invokes the injected callback without module patching', async () => {
  const send = vi.fn(async () => undefined);
  const note = 'never call jest.mock or mock.module';

  await sendWelcome({ address: 'ada@example.test', mailer: { send }, note });
  expect(send).toHaveBeenCalledWith('ada@example.test');
});
