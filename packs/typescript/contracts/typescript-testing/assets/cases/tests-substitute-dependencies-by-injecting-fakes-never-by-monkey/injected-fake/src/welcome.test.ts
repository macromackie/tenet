import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sendWelcome } from './welcome.ts';

test('sends a welcome message through the injected mailer', async () => {
  const sent: string[] = [];
  const fakeMailer = {
    async send(address: string): Promise<void> {
      sent.push(address);
    },
  };

  await sendWelcome({ address: 'ada@example.test', mailer: fakeMailer });
  assert.deepEqual(sent, ['ada@example.test']);
});
