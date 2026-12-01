const REMOVE = 'Remove';

export function Nav({ onRemove }: { readonly onRemove: () => void }) {
  return (
    <nav>
      <a href="#" onClick={(event) => { event.preventDefault(); onRemove(); }}>{REMOVE}</a>
    </nav>
  );
}
