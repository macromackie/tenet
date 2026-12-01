export function Board({ isLoading, hasError }: { isLoading: boolean; hasError: boolean }) {
  return (
    <main>
      {!(isLoading && !hasError) && <Table />}
      {isLoading && !hasError && <Spinner />}
    </main>
  );
}
