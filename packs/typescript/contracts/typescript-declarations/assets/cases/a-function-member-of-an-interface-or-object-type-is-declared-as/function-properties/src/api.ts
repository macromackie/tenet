export type User = { readonly id: string };

export type Api = {
  readonly fetchUser: (id: string) => Promise<User>;
  readonly close: () => void;
  readonly parse: <T>(text: string) => T;
};
