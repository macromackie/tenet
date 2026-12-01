const DEFAULT_NAME = 'guest';

export type UserStore = { readonly name: (id: string) => string };

export function createUserStore(load: (id: string) => string | undefined): UserStore {
  const cache = new Map<string, string>();

  return {
    name: (id) => {
      const known = cache.get(id);

      if (known !== undefined) {
        return known;
      }

      const name = load(id) ?? DEFAULT_NAME;

      cache.set(id, name);

      return name;
    },
  };
}
