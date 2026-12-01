export function canEdit(isOwner: boolean, isAdmin: boolean, isRoot: boolean, isOpen: boolean, hasItems: boolean): boolean {
  const isPrivileged = isOwner || isAdmin || isRoot;

  return isPrivileged && isOpen && hasItems;
}
