export function PricingPage({ plans }: { readonly plans: readonly { readonly id: string; readonly name: string }[] }) {
  return (
    <main>
      <nav>
        <a href="/">Home</a>
        <a href="/docs">Docs</a>
      </nav>
      <h1>Pricing</h1>
      <p>Pick the plan that fits your team.</p>
      <ul>
        {plans.map((plan) => (
          <li key={plan.id}>{plan.name}</li>
        ))}
      </ul>
    </main>
  );
}
