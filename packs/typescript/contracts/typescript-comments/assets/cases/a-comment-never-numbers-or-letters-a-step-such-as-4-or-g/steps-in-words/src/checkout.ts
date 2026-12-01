export function checkout(total: number): string {
  // Reject an empty cart before any money moves.
  if (total <= 0) {
    return 'empty';
  }

  // Charge once the cart is known to hold something.
  return 'charged';
}
