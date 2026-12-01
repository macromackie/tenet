export function verify(token: string, known: ReadonlySet<string>): void {
  if (!known.has(token)) {
    throw new Error(`unknown token ${token}`);
  }
}
