const OPEN = 'Open';
const SELECT = 'Select';

type RowActionsProps = { readonly onOpen: () => void; readonly onSelect: () => void };

export function RowActions({ onOpen, onSelect }: RowActionsProps) {
  return (
    <div>
      <button onClick={onOpen} type="button">{OPEN}</button>
      <div onClick={onSelect} onKeyDown={onSelect} role="button" tabIndex={0}>{SELECT}</div>
    </div>
  );
}
