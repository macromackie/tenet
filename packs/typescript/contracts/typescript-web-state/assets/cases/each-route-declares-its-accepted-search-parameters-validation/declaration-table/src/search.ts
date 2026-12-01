type Param<T> = { readonly fallback: T; readonly read: (raw: string) => T | undefined };

const PARAMS = {
  status: { fallback: 'open', read: (raw) => (raw === 'open' || raw === 'closed' ? raw : undefined) } as Param<string>,
  page: {
    fallback: 1,
    read: (raw) => (/^[1-9][0-9]*$/u.test(raw) ? Number(raw) : undefined),
  } as Param<number>,
};

export type Search = { readonly [K in keyof typeof PARAMS]: (typeof PARAMS)[K]['fallback'] };

export function parseSearch(params: URLSearchParams): Search {
  const entries = Object.entries(PARAMS).map(([name, param]) => {
    const raw = params.get(name);

    return [name, (raw === null ? undefined : (param as Param<unknown>).read(raw)) ?? param.fallback];
  });

  return Object.fromEntries(entries) as Search;
}

export function formatSearch(search: Search): string {
  const params = new URLSearchParams();

  for (const [name, param] of Object.entries(PARAMS)) {
    const value = search[name as keyof Search];

    if (value !== param.fallback) {
      params.set(name, String(value));
    }
  }

  return params.size > 0 ? `?${params}` : '';
}
