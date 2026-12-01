import { useState } from 'react';

type User = { readonly name: string; readonly email: string };

export function UserRow({ user }: { readonly user: User }) {
  const [current] = useState(user);

  return (
    <li>
      <strong>{current.name}</strong>
      <span>{current.email}</span>
    </li>
  );
}
