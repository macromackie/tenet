import { HttpMethod } from './http-method.ts';

const ACTION_DELETE = 'DELETE';

export function isRemoval(action: string): boolean {
  return action === ACTION_DELETE;
}

export async function sendAudit(body: string): Promise<Response> {
  return fetch('/audit', { body, method: HttpMethod.Post });
}
