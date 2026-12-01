export function PricingPage() {
  const isNarrow = window.innerWidth < 600;

  return (
    <main>
      <h1>Pricing</h1>
      <p>{isNarrow ? 'Swipe to compare plans.' : 'Compare plans side by side.'}</p>
    </main>
  );
}
