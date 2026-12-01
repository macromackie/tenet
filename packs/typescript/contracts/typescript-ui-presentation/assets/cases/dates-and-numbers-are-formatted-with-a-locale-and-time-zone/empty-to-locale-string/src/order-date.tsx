export function OrderDate({ createdAt }: { readonly createdAt: Date }) {
  return <p>{createdAt.toLocaleString()}</p>;
}
