type Source = { readonly repositoryId: number; readonly tenant: string };

const SOURCES: readonly Source[] = [
  { repositoryId: 7731, tenant: 'tenant-a' },
  { repositoryId: 7732, tenant: 'tenant-b' },
];

type Delivery = { readonly action: string; readonly repository: { readonly full_name: string; readonly id: number } };

export function route(delivery: Delivery): string {
  const source = SOURCES.find(({ repositoryId }) => repositoryId === delivery.repository.id);

  if (source === undefined) {
    throw new Error(`unknown repository ${JSON.stringify(delivery.repository.full_name)}`);
  }

  return `${source.tenant}:${delivery.action}`;
}
