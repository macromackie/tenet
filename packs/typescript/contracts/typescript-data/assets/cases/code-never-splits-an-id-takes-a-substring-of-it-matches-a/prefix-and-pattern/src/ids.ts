export function isAdmin(userId: string): boolean {
  return userId.startsWith('adm_');
}

export function sequence(invoiceId: string): number {
  const match = /^inv_(\d+)$/u.exec(invoiceId);

  return Number(match?.[1]);
}
