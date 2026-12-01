export function total(order: { lines: readonly { price: number }[] }): number {
  let sum = 0;

  for (let index = 0; index < order.lines.length; index += 1) {
    sum += order.lines[index].price;
  }

  return sum;
}
