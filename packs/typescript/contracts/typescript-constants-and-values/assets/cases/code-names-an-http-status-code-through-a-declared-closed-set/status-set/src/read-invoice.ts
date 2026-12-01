import { HttpStatus } from './http-status.ts';

export function respondWithInvoice(invoice: string | undefined): Response {
  return invoice === undefined ? new Response(null, { status: HttpStatus.NotFound }) : new Response(invoice, { status: HttpStatus.Ok });
}

export function isFound(response: Response): boolean {
  return response.status !== HttpStatus.NotFound;
}
