export function buildOperation(body: string): (left: number, right: number) => number {
  return new Function('left', 'right', body) as (left: number, right: number) => number;
}
