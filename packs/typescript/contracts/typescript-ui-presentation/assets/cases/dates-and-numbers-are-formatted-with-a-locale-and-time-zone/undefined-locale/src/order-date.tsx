export function OrderDate({ createdAt }: { readonly createdAt: Date }) {
  return <p>{createdAt.toLocaleDateString(undefined, { dateStyle: 'medium' })}</p>;
}
