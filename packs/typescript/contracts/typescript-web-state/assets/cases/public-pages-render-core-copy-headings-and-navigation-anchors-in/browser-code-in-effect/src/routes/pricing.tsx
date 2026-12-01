import { useEffect, useState } from 'react';

export function PricingPage() {
  const [isNarrow, setIsNarrow] = useState(false);

  useEffect(() => {
    const query = window.matchMedia('(max-width: 600px)');
    const update = () => setIsNarrow(query.matches);

    update();
    query.addEventListener('change', update);

    return () => query.removeEventListener('change', update);
  }, []);

  return (
    <main>
      <nav>
        <a href="/">Home</a>
      </nav>
      <h1>Pricing</h1>
      <p>Pick the plan that fits your team.</p>
      <button type="button" onClick={() => window.print()}>
        Print
      </button>
      {isNarrow ? <p>Swipe to compare plans.</p> : null}
    </main>
  );
}
