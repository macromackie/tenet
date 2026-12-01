import { createContext, useContext } from 'react';

export const LatestSecretContext = createContext<{ secret: string | undefined; setSecret: (value: string) => void }>({
  secret: undefined,
  setSecret: () => undefined,
});

export function useLatestSecret() {
  return useContext(LatestSecretContext);
}
