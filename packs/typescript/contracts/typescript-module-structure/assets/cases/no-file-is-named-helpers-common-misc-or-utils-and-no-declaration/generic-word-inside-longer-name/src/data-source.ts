export type Row = { id: string };

export type Page = { data: Row[]; item: Row | null };

export const datasetRows: Row[] = [];

export function itemTotal(page: Page): number {
  return page.data.length + (page.item === null ? 0 : 1);
}
