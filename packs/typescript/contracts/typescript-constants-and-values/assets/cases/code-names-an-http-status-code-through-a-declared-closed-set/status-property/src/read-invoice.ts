export function respondWithInvoice(invoice: string | undefined): Response {
  return invoice === undefined ? new Response(null, { status: 404 }) : new Response(invoice);
}
