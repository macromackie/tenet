import { startServer, stopServer } from './server.ts';

async function scenarioOne(url: string): Promise<void> {
  await fetch(url + '/orders', { body: '{"id":1}', method: 'POST' });
  const again = await fetch(url + '/orders', { body: '{"id":1}', method: 'POST' });
  if (again.status !== 409) {
    throw new Error('a duplicate order was accepted');
  }
}

async function scenarioTwo(url: string): Promise<void> {
  const body = await (await fetch(url + '/orders/1')).json();
  if (body.total !== body.lines.reduce((sum: number, line: { price: number }) => sum + line.price, 0)) {
    throw new Error('the order total differs from its lines');
  }
}

async function main(): Promise<void> {
  const server = await startServer();
  try {
    await scenarioOne(server.url);
    await scenarioTwo(server.url);
  } finally {
    await stopServer(server);
  }
}

await main();
