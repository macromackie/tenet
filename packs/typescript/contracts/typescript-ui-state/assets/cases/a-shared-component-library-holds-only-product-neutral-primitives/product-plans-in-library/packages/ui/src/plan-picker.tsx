const PLANS = [
  { id: 'team', label: 'Team', monthlyCents: 1200, seatLimit: 10 },
  { id: 'enterprise', label: 'Enterprise', monthlyCents: 9900, seatLimit: 500 },
] as const;

export function PlanPicker({ onPick }: { readonly onPick: (plan: string) => void }) {
  return (
    <ul>
      {PLANS.map((plan) => (
        <li key={plan.id}>
          <button type="button" onClick={() => onPick(plan.id)}>
            {plan.label} for {plan.monthlyCents / 100} a month, up to {plan.seatLimit} seats
          </button>
        </li>
      ))}
    </ul>
  );
}
