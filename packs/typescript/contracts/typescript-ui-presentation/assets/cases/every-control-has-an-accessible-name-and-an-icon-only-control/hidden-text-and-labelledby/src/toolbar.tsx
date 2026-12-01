import { TrashIcon } from './icons.tsx';

const DELETE = 'Delete draft';
const SEARCH = 'Search drafts';

export function Toolbar({ onDelete, onSearch }: { readonly onDelete: () => void; readonly onSearch: (query: string) => void }) {
  return (
    <div>
      <button onClick={onDelete} type="button">
        <TrashIcon />
        <span className="visually-hidden">{DELETE}</span>
      </button>
      <h2 id="search-title">{SEARCH}</h2>
      <input aria-labelledby="search-title" onChange={(event) => onSearch(event.target.value)} type="search" />
    </div>
  );
}
