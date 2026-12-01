type Invoice = { readonly accountId: string; readonly isLocked: boolean };

export function readUpdateStatus({ accountId, invoice }: { accountId: string | undefined; invoice: Invoice | undefined }): number {
  if (accountId === undefined) {
    return 401;
  }

  if (invoice === undefined || invoice.accountId !== accountId) {
    return 404;
  }

  return invoice.isLocked ? 403 : 200;
}
