export type Base = { readonly id: string };

export interface Admin extends Base {
  readonly level: number;
}
