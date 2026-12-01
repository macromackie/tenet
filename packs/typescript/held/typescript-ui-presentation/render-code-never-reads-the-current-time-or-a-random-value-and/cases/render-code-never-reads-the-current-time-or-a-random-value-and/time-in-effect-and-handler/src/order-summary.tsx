import { useEffect, useState } from 'react';

const MISSING = 'Unknown';

export function OrderSummary({ count }: { readonly count: number | undefined }) {
  const [now, setNow] = useState(0);
  const [token, setToken] = useState('');

  useEffect(() => setNow(Date.now()), []);

  return (
    <p>
      <button onClick={() => setToken(String(Math.random()))} type="button">{token}</button>
      {now} {count === undefined ? MISSING : count}
    </p>
  );
}
