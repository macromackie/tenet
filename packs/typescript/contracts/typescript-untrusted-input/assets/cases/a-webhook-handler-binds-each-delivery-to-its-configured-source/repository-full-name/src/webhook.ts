const TENANTS = new Map<string, string>([['acme/shop', 'tenant-a'], ['acme/blog', 'tenant-b']]);

type Delivery = { readonly repository: { readonly full_name: string }; readonly action: string };

export function route(delivery: Delivery): string {
  const tenant = TENANTS.get(delivery.repository.full_name);

  if (tenant === undefined) {
    throw new Error(`unknown repository ${delivery.repository.full_name}`);
  }

  return `${tenant}:${delivery.action}`;
}
