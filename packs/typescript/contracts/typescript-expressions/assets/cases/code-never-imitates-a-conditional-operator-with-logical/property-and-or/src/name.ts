export function displayName(user: { name: string } | null): string {
  const name = user && user.name || 'guest';

  return name;
}
