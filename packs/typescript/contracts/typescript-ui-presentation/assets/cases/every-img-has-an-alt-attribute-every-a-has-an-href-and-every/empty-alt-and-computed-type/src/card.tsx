import { Image } from './image.tsx';

type CardProps = { readonly kind: 'button' | 'submit'; readonly picture: string; readonly title: string };

export function Card({ kind, picture, title }: CardProps) {
  return (
    <figure>
      <img alt="" src={picture} />
      <Image src={picture} />
      <a
        href={`/cards/${title}`}
      >
        {title}
      </a>
      <button type={kind}>{title}</button>
    </figure>
  );
}
