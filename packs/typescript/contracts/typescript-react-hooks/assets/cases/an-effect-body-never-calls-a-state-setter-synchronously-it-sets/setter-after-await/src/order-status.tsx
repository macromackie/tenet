import { useEffect, useState } from 'react';

export function OrderStatus({ readStatus }: { readonly readStatus: () => Promise<string> }) {
  const [status, setStatus] = useState('pending');

  useEffect(() => {
    const controller = new AbortController();

    async function load(): Promise<void> {
      const next = await readStatus();

      if (!controller.signal.aborted) {
        setStatus(next);
      }
    }

    void load();

    return () => controller.abort();
  }, [readStatus]);

  return <p>{status}</p>;
}
