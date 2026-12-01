import { useSession } from '../session';

export function PricingPage() {
  const session = useSession();

  return (
    <main>
      <h1>Pricing</h1>
      <p>{session.user ? `Welcome back, ${session.user.name}.` : 'Pick the plan that fits your team.'}</p>
    </main>
  );
}
