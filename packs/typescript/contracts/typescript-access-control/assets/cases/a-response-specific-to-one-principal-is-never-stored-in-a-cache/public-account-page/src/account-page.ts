export function respondWithAccount({ html }: { html: string }): Response {
  return new Response(html, { headers: { 'cache-control': 'public, max-age=60', 'content-type': 'text/html' } });
}
