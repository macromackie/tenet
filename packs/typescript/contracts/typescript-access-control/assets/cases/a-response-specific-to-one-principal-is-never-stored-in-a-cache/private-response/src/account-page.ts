export function respondWithAccount({ html }: { html: string }): Response {
  return new Response(html, { headers: { 'cache-control': 'private, no-store', 'content-type': 'text/html' } });
}
