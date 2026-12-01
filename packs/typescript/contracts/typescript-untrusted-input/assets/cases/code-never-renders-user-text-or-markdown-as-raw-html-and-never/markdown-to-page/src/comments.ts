import { marked } from 'marked';

export function renderPost(post: { readonly body: string }): Response {
  return new Response(`<article>${marked.parse(post.body)}</article>`, { headers: { 'content-type': 'text/html' } });
}
