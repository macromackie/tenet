import { HttpMethod } from './http-method.ts';

export function isLogout(request: Request): boolean {
  return request.method === HttpMethod.Post;
}

export async function sendLogout(): Promise<Response> {
  return fetch('/logout', { method: HttpMethod.Post });
}
