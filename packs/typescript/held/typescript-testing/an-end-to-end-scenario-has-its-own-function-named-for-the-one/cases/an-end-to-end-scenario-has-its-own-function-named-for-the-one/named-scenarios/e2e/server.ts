export async function startServer(): Promise<{ url: string }> {
  return { url: 'http://localhost:4010' };
}

export async function stopServer(server: { url: string }): Promise<void> {
  void server;
}
