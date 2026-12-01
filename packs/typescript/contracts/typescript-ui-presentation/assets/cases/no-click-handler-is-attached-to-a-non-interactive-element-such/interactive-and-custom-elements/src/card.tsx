export function Card({ onClick }: { readonly onClick: () => void }) {
  return <button onClick={onClick} type="button">{LABEL}</button>;
}

const LABEL = 'Card';
