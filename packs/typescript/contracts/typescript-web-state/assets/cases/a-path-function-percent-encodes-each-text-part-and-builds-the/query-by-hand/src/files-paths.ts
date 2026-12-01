export function fileSearch({ folder, term, page }: { readonly folder: string; readonly term: string; readonly page: number }): string {
  return `/api/folders/${encodeURIComponent(folder)}/files?q=${term}&page=${page}`;
}
