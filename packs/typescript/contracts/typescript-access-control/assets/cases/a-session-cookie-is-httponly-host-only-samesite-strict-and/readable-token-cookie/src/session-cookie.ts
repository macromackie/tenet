export function writeSessionCookie({ token }: { token: string }): string {
  return `session=${token}; Path=/; Domain=example.com; SameSite=Lax; Secure`;
}
