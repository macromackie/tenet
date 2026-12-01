export function readAction(request: Request): string {
  switch (request.method.toUpperCase()) {
    case 'GET':
      return 'read';
    default:
      return 'write';
  }
}

export function isSafe(method: string): boolean {
  return ['GET', 'HEAD'].includes(method);
}
