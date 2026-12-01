type User = { readonly id: string; readonly name: string; readonly passwordHash: string; readonly internalNotes: string };

export function UserCard({ user }: { readonly user: User }) {
  return <h2>{user.name}</h2>;
}
