export function writeSessionCookie({ isLoopback, sessionId }: { isLoopback: boolean; sessionId: string }): string {
  const secure = isLoopback ? '' : '; Secure';

  return `session=${encodeURIComponent(sessionId)}; Path=/; HttpOnly; SameSite=Strict${secure}`;
}
