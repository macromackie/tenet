export function renderComment(comment: { readonly text: string }): Response {
  return new Response(`<p>${comment.text}</p>`, { headers: { 'content-type': 'text/html' } });
}
