export async function deleteInvoice(request: Request): Promise<number> {
  const body = (await request.json()) as { isAdmin?: boolean };

  if (body.isAdmin !== true) {
    return 403;
  }

  return 204;
}
