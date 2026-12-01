export function ProfileCard({
  name,
  fetchedAt,
  routeLabel,
  onFetchRequested,
  onRouteChosen,
}: {
  readonly name: string;
  readonly fetchedAt: string;
  readonly routeLabel: string;
  readonly onFetchRequested: () => void;
  readonly onRouteChosen: () => void;
}) {
  return (
    <section>
      <h2>{name}</h2>
      <p>Loaded {fetchedAt}</p>
      <button type="button" onClick={onFetchRequested}>
        Reload
      </button>
      <button type="button" onClick={onRouteChosen}>
        {routeLabel}
      </button>
    </section>
  );
}
