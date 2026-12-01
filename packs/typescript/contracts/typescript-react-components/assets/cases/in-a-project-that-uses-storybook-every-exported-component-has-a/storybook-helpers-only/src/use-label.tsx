import { useState } from 'react';

export const DEFAULT_LABEL = 'Save';

export function useLabel() {
  const [label, setLabel] = useState(DEFAULT_LABEL);

  return [label, setLabel] as const;
}
