export class Manager {
  readonly ids: string[] = [];
}

type Item = { id: string; total: number };

const data: Item[] = [];

export function countInvoices(manager: Manager): number {
  return manager.ids.length + data.length;
}
