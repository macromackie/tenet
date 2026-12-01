export function readCart(id: string): string {
  return id;
}

export function isEmpty(count: number): boolean {
  return count === 0;
}

export function onCheckout(): string {
  return readCart('current');
}

export function useCart(): string {
  return readCart('current');
}
