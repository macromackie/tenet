export function Toolbar({ onSearch }: { readonly onSearch: (query: string) => void }) {
  return <input onChange={(event) => onSearch(event.target.value)} type="search" />;
}
