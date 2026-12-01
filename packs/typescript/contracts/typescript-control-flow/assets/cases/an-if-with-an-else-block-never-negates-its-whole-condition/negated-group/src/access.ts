export function access(user: { admin: boolean; owner: boolean }): string {
  let level = 'none';

  if (!(user.admin || user.owner)) {
    level = 'read';
  } else {
    level = 'write';
  }

  return level;
}
