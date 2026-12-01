import { Card } from './card.tsx';

const LABEL = 'Select';

export function RowActions({ onSelect }: { readonly onSelect: () => void }) {
  return (
    <ul>
      <li
        onKeyUp={onSelect}
        role="option"
        aria-selected={false}
        onClick={onSelect}
      >
        {LABEL}
      </li>
      <Card onClick={onSelect} />
      <a href="/rows" onClick={onSelect}>{LABEL}</a>
      <input onClick={onSelect} type="checkbox" />
    </ul>
  );
}
