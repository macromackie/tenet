export function writeSessionCookie({ isLoopback, sessionId }: { isLoopback: boolean; sessionId: string }): string {
  const attributes = [`session=${encodeURIComponent(sessionId)}`, 'Path=/', 'HttpOnly', 'SameSite=Strict'];

  if (!isLoopback) {
    attributes.push('Secure');
  }

  return attributes.join('; ');
}
