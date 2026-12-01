export function fileSearch({ folder, term }: { readonly folder: string; readonly term: string }): string {
  return `/api/folders/${folder}/files?${new URLSearchParams({ q: term })}`;
}
