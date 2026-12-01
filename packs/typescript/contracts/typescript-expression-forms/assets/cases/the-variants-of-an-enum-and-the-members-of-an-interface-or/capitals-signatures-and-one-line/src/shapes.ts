export interface Table {
  readonly Id: string;
  [column: string]: unknown;
  alpha?: number;
  count(): number;
  readonly omega: string;
}

export type Pair = { left: string, right: string };
