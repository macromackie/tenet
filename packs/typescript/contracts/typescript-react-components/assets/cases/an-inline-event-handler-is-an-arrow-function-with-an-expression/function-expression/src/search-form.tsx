type SearchFormProps = { readonly onSearch: (query: string) => void; readonly query: string };

export function SearchForm({ onSearch, query }: SearchFormProps) {
  return (
    <form
      onSubmit={function (event) {
        event.preventDefault();
        onSearch(query);
      }}
    >
      <input defaultValue={query} name="query" />
    </form>
  );
}
