import { TrashIcon } from './icons.tsx';

const SAVE = 'Save';
const DELETE = 'Delete draft';
const SEARCH = 'Search';

export function Toolbar({ onDelete, onSave }: { readonly onDelete: () => void; readonly onSave: () => void }) {
  return (
    <div>
      <button onClick={onSave} type="button">{SAVE}</button>
      <button aria-label={DELETE} onClick={onDelete} type="button"><TrashIcon /></button>
      <label>
        {SEARCH}
        <input type="search" />
      </label>
    </div>
  );
}
