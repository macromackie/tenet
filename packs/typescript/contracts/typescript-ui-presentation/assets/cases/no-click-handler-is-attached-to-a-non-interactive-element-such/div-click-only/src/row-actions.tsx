const LABEL = 'Select';

export function RowActions({ onSelect }: { readonly onSelect: () => void }) {
  return <div onClick={onSelect}>{LABEL}</div>;
}
