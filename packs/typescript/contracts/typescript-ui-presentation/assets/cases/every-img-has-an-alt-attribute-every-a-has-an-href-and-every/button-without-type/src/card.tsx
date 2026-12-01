export function Card({ onClose, title }: { readonly onClose: () => void; readonly title: string }) {
  return (
    <form>
      <button onClick={onClose}>{title}</button>
    </form>
  );
}
