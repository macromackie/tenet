export function Card({ onOpen, title }: { readonly onOpen: () => void; readonly title: string }) {
  return <a onClick={onOpen}>{title}</a>;
}
