import { realClient } from './real-client.ts';

export function createClient() {
  if (process.env.NODE_ENV === 'test') {
    return { send: async () => undefined };
  }
  return realClient;
}
