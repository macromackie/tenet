export function canEdit(isOwner: boolean, isAdmin: boolean, isRoot: boolean, isOpen: boolean, hasItems: boolean): boolean {
  if (isOpen && hasItems && isOwner || isAdmin || isRoot) {
    return true;
  }

  return false;
}
