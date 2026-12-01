const TENANTS = new Map<number, string>([[48213, 'tenant-a'], [90117, 'tenant-b']]);

type Delivery = { readonly installation: { readonly id: number }; readonly action: string };

export function route(delivery: Delivery): string {
  const tenant = TENANTS.get(delivery.installation.id);

  if (tenant === undefined) {
    throw new Error(`unknown installation ${delivery.installation.id}`);
  }

  return `${tenant}:${delivery.action}`;
}
