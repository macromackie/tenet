import { HttpStatus as Status } from './http-status.ts';

const PAGE_SIZE = 200;

export function respondWithPage(rows: readonly string[]): Response {
  return new Response(rows.slice(0, PAGE_SIZE).join('\n'), { status: Status.Ok });
}
