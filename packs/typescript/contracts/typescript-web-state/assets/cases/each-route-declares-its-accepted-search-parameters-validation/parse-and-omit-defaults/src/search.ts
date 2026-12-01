type Status = 'open' | 'closed';
export type Search = { readonly status: Status; readonly page: number };

const DEFAULTS: Search = { status: 'open', page: 1 };

export function parseSearch(params: URLSearchParams): Search {
  const status = params.get('status');
  const page = Number(params.get('page'));

  return {
    status: status === 'open' || status === 'closed' ? status : DEFAULTS.status,
    page: Number.isInteger(page) && page >= 1 ? page : DEFAULTS.page,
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
