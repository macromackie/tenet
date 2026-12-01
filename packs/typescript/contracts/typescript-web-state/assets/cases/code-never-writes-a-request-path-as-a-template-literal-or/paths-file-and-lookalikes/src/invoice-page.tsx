import { invoicePath } from './billing-paths';

const HOME = '/';

export async function loadInvoice(id: string, base: string): Promise<string> {
  const response = await fetch(invoicePath({ id }));
  const mirror = await fetch(`${base}/health`);

  return `Invoice ${id} loaded from ${HOME} with status ${response.status} and ${mirror.status}`;
}
