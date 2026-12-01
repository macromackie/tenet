export function canEdit(isOwner: boolean, isAdmin: boolean, isRoot: boolean, isOpen: boolean, hasItems: boolean): boolean {
  const isPrivileged = isOwner || isAdmin;
  const isReady = isOpen && hasItems;
  const hasRights = isPrivileged && isReady || isRoot;

  return hasRights;
}
