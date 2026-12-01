function InvoiceTotal({ total }: { readonly total: string }) {
  return (
    <p>
      <strong>
        <span>{total}</span>
      </strong>
    </p>
  );
}

export function InvoicePage({ total }: { readonly total: string }) {
  return (
    <>
      <main>
        <section>
          <article>
            <>
              <div>
                <InvoiceTotal total={total} />
              </div>
            </>
          </article>
        </section>
      </main>
    </>
  );
}
