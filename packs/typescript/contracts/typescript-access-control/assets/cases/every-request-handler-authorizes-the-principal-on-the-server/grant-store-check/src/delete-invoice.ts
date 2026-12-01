import type { GrantStore, Principal } from './grants.ts';

export async function deleteInvoice({ grants, principal }: { grants: GrantStore; principal: Principal }): Promise<number> {
  if (!(await grants.allows({ action: 'invoice:delete', principalId: principal.id }))) {
    return 403;
  }

  return 204;
}
