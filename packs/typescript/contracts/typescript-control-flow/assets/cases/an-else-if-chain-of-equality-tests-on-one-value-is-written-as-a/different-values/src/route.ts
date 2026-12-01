export function route(request: { method: string; path: string }, limit: number, used: number, retries: number): string {
  if (request.method === 'GET') {
    return 'read';
  } else if (request.path === '/health') {
    return 'health';
  } else if (used === limit) {
    return 'full';
  } else if (retries === limit) {
    return 'retry';
  }

  return 'other';
}
