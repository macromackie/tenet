export async function loadInvoice(fetchInvoice: () => Promise<string>): Promise<string> {
  return (await fetchInvoice()).toUpperCase();
}
