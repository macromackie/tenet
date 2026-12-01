export type User = { readonly id: string };

export type Api = {
  fetchUser(id: string): Promise<User>;
  readonly close: () => void;
};
