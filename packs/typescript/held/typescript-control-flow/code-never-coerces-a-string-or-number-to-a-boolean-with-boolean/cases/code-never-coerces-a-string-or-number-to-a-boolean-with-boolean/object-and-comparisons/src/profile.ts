export type Session = { token: string };

export function describe(name: string, visits: number, session: Session | null): string {
  const signedIn = Boolean(session);
  const named = name.length > 0;
  const returning = visits !== 0;

  return signedIn && named && returning ? `${name} is back` : 'new visitor';
}
