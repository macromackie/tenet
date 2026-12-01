import type { ReactNode } from 'react';

export function AppProviders({ children }: { readonly children: ReactNode }) {
  return <>{children}</>;
}
