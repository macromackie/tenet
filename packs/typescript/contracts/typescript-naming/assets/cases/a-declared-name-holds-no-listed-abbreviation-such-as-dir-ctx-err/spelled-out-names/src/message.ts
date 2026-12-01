export function readMessage({ request }: { request: { readonly body: string } }): string {
  const message = request.body;

  return message;
}
