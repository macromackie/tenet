export type Callable = {
  (value: number): string;
  readonly [key: string]: unknown;
};

export class Store {
  read(id: string): string {
    return id;
  }
}

export const api = {
  fetchUser(id: string): string {
    return id;
  },
};
