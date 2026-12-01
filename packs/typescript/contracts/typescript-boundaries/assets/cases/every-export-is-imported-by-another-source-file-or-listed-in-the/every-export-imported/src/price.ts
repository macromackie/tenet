export interface Price {
  readonly cents: number;
}

export const price = (cents: number): Price => ({ cents });
