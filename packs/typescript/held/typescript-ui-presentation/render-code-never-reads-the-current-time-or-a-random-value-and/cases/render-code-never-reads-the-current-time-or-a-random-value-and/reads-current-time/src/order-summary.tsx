export function OrderSummary({ createdAt }: { readonly createdAt: number }) {
  const ageMs = Date.now() - createdAt;

  return <p>{Math.round(ageMs / 1000)}</p>;
}
