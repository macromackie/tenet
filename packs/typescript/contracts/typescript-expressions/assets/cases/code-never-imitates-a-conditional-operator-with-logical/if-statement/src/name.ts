export function displayName(user: { name: string } | undefined): string {
  if (user === undefined) {
    return 'guest';
  }

  return user.name;
}
