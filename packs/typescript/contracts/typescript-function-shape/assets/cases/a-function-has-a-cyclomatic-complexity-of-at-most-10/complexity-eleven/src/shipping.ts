type Order = { readonly country: string; readonly isExpress: boolean; readonly weight: number; readonly coupon?: string };

export function readShipping(order: Order): number {
  let cost = 5;

  if (order.weight > 10 && order.weight < 100 && order.country !== 'NL') {
    cost += 10;
  }

  if (order.isExpress || order.weight > 20) {
    cost *= 2;
  }

  for (const letter of order.coupon ?? '') {
    if (letter === 'F' || letter === 'Z') {
      cost = 0;
    }
  }

  return order.country === 'BE' ? cost + 1 : cost;
}
