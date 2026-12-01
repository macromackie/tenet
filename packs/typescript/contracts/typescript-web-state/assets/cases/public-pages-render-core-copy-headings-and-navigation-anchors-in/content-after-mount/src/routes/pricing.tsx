import { useEffect, useState } from 'react';

export function PricingPage() {
  const [isMounted, setIsMounted] = useState(false);

  useEffect(() => {
    setIsMounted(true);
  }, []);

  if (!isMounted) {
    return null;
  }

  return (
    <main>
      <h1>Pricing</h1>
      <p>Pick the plan that fits your team.</p>
    </main>
  );
}
