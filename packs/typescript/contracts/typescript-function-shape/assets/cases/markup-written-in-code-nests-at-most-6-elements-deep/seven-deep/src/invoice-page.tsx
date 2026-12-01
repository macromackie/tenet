export function InvoicePage({ total }: { readonly total: string }) {
  return (
    <main>
      <section>
        <article>
          <div>
            <p>
              <strong>
                <span>{total}</span>
              </strong>
            </p>
          </div>
        </article>
      </section>
    </main>
  );
}
