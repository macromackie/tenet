export function sum(price: number, tax: number): string {
  const total = price + tax;
  const sign = '+';
  const pattern = /a+b/v;

  // price + tax stays a number
  return `${sign}${total + 1} ${pattern.source}`;
}
