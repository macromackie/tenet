type Status = 'open' | 'closed';
export type Search = { readonly status: Status; readonly page: number };

const DEFAULTS: Search = { status: 'open', page: 1 };

export function parseSearch(params: URLSearchParams): Search {
  return {
    status: (params.get('status') ?? DEFAULTS.status) as Status,
    page: Number(params.get('page') ?? DEFAULTS.page),
  };
}

export function formatSearch(search: Search): string {
  const params = new URLSearchParams();

  if (search.status !== DEFAULTS.status) {
    params.set('status', search.status);
  }

  if (search.page !== DEFAULTS.page) {
    params.set('page', String(search.page));
  }

  return params.size > 0 ? `?${params}` : '';
}
