export interface Client {
  send(to: string, body: string): Promise<void>;
}

export function sendReceipt(client: Client, to: string): Promise<void> {
  return client.send(to, 'Thank you for your order.');
}
