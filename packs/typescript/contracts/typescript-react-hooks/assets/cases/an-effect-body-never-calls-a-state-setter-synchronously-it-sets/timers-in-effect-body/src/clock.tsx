import { useEffect, useState } from 'react';

export function Clock(): string {
  const [ticks, setTicks] = useState(0);

  useEffect(() => {
    const interval = setInterval(() => setTicks((count) => count + 1), 1000);
    const timeout = setTimeout(() => undefined, 5000);

    setImmediate(() => undefined);

    return () => {
      clearInterval(interval);
      clearTimeout(timeout);
    };
  }, []);

  return String(ticks);
}
