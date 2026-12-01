export function canEdit(owner: boolean, admin: boolean, locked: boolean): boolean {
  return (owner || admin) && !locked;
}
