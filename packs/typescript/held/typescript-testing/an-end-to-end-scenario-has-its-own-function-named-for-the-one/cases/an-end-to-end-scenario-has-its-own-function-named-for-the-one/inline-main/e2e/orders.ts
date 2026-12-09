import { startServer, stopServer } from './server.ts';

async function main(): Promise<void> {
  const server = await startServer();
  try {
    await fetch(server.url + '/orders', { body: '{"id":1}', method: 'POST' });
    const again = await fetch(server.url + '/orders', { body: '{"id":1}', method: 'POST' });
    if (again.status !== 409) {
      throw new Error('a duplicate order was accepted');
    }
    const body = await (await fetch(server.url + '/orders/1')).json();
    if (body.total !== body.lines.reduce((sum: number, line: { price: number }) => sum + line.price, 0)) {
      throw new Error('the order total differs from its lines');
    }
  } finally {
    await stopServer(server);
  }
}

await main();
