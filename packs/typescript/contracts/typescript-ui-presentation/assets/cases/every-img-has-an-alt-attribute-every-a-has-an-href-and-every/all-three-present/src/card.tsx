type CardProps = { readonly href: string; readonly onClose: () => void; readonly picture: string; readonly title: string };

export function Card({ href, onClose, picture, title }: CardProps) {
  return (
    <article>
      <img alt={title} src={picture} />
      <a href={href}>{title}</a>
      <button onClick={onClose} type="button">{title}</button>
    </article>
  );
}
