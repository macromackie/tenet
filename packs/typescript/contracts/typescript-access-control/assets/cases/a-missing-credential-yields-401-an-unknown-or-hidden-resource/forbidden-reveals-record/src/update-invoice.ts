type Invoice = { readonly accountId: string; readonly isLocked: boolean };

export function readUpdateStatus({ accountId, invoice }: { accountId: string | undefined; invoice: Invoice | undefined }): number {
  if (accountId === undefined) {
    return 401;
  }

  if (invoice === undefined) {
    return 404;
  }

  if (invoice.accountId !== accountId) {
    return 403;
  }

  return invoice.isLocked ? 403 : 200;
}
