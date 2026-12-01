function segment(value: string): string {
  return encodeURIComponent(value);
}

function toQuery(fields: Record<string, string | number | undefined>): string {
  const query = new URLSearchParams();

  for (const [name, value] of Object.entries(fields)) {
    if (value !== undefined) {
      query.append(name, String(value));
    }
  }

  return query.size > 0 ? `?${query}` : '';
}

export function fileSearch({ folder, term, page }: { readonly folder: string; readonly term: string; readonly page?: number }): string {
  return `/api/folders/${segment(folder)}/files${toQuery({ q: term, page })}`;
}
