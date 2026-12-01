const LABEL = 'Select';

export function RowActions({ onSelect }: { readonly onSelect: () => void }) {
  return <span onClick={onSelect} role="button" tabIndex={0}>{LABEL}</span>;
}
