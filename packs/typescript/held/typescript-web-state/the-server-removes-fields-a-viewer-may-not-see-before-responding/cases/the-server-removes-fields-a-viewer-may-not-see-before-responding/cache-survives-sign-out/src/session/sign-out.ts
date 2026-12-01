export async function signOut(goTo: (path: string) => void): Promise<void> {
  await fetch('/api/session', { method: 'DELETE' });
  goTo('/login');
}
