import { TrashIcon } from './icons.tsx';

export function Toolbar({ onDelete }: { readonly onDelete: () => void }) {
  return <button onClick={onDelete} type="button"><TrashIcon /></button>;
}
