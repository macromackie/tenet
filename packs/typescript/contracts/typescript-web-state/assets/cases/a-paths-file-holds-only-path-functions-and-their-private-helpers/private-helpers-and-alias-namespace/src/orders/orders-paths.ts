const ROOT = '/api/orders';

function encode(value: string): string {
  return encodeURIComponent(value);
}

export function orderDetail({ orderId }: { readonly orderId: string }): string {
  return `${ROOT}/${encode(orderId)}`;
}

export function orderCancel({ orderId }: { readonly orderId: string }): string {
  return `${ROOT}/${encode(orderId)}/cancel`;
}
