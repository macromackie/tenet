export function isLogout(request: Request): boolean {
  return request.method === 'POST';
}
