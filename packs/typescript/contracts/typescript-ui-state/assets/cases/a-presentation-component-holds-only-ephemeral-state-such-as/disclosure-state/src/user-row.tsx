import { useState } from 'react';

type User = { readonly name: string; readonly email: string };

export function UserRow({ user }: { readonly user: User }) {
  const [isOpen, setIsOpen] = useState(false);

  return (
    <li>
      <button type="button" aria-expanded={isOpen} onClick={() => setIsOpen(!isOpen)}>
        {user.name}
      </button>
      {isOpen ? <p>{user.email}</p> : null}
    </li>
  );
}
