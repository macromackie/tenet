type Order = { readonly country: string; readonly isExpress: boolean; readonly weight: number; readonly coupon?: string };

function isFreeCoupon(coupon: string): boolean {
  return [...coupon].some((letter) => letter === 'F' || letter === 'Z');
}

export function readShipping(order: Order): number {
  let cost = 5;

  if (order.weight > 10 && order.weight < 100 && order.country !== 'NL') {
    cost += 10;
  }

  if (order.isExpress || order.weight > 20) {
    cost *= 2;
  }

  if (isFreeCoupon(order.coupon ?? '')) {
    cost = 0;
  }

  return order.country === 'BE' ? cost + 1 : cost;
}
