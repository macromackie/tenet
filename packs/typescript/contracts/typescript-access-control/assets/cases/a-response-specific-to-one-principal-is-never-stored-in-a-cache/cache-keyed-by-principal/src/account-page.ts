const pages = new Map<string, string>();

export function respondWithAccount({ html, path, principalId }: { html: string; path: string; principalId: string }): Response {
  const key = `${principalId}:${path}`;
  const page = pages.get(key) ?? html;

  pages.set(key, page);

  return new Response(page, { headers: { 'cache-control': 'private, no-store', 'content-type': 'text/html' } });
}
