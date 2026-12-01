const OWNERS = [
  { email: 'ops@example.com', tenant: 'tenant-a' },
  { email: 'dev@example.com', tenant: 'tenant-b' },
];

type Delivery = { readonly sender: { readonly email: string }; readonly action: string };

export function route(delivery: Delivery): string {
  const owner = OWNERS.find((entry) => entry.email === delivery.sender.email);

  if (owner === undefined) {
    throw new Error('unknown sender');
  }

  return `${owner.tenant}:${delivery.action}`;
}
