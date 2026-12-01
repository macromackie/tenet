export function InvoicePage({ total }: { readonly total: string }) {
  return (
    <main>
      <section>
        <article>
          <div>
            <p>
              <strong>{total}</strong>
            </p>
          </div>
        </article>
      </section>
    </main>
  );
}
