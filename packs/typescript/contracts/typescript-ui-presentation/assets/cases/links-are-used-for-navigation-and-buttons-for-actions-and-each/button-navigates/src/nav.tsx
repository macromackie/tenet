const ORDERS = 'Orders';

export function Nav() {
  return (
    <nav>
      <button onClick={() => { window.location.href = '/orders'; }} type="button">{ORDERS}</button>
    </nav>
  );
}
