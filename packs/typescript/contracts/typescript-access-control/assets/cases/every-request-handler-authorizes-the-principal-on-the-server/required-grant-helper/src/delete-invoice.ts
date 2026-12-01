import type { GrantStore, Principal } from './grants.ts';

async function isAllowed({ action, grants, principal }: { action: string; grants: GrantStore; principal: Principal }): Promise<boolean> {
  return grants.allows({ action, principalId: principal.id });
}

export async function deleteInvoice({ grants, principal }: { grants: GrantStore; principal: Principal }): Promise<number> {
  const isPermitted = await isAllowed({ action: 'invoice:delete', grants, principal });

  return isPermitted ? 204 : 403;
}
