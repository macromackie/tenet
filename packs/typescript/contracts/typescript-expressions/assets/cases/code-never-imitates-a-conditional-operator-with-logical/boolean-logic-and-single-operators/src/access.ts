export function canEdit(isAdmin: boolean, isActive: boolean, isOwner: boolean): boolean {
  return isAdmin && isActive || isOwner;
}

export function nameOr(name: string): string {
  return name || 'guest';
}

export function showBanner(isNew: boolean, hasName: boolean): boolean {
  return isNew && hasName;
}
