export function InvoicePage({ lines }: { readonly lines: readonly string[] }) {
  return (
    <main>
      <section>
        <article>
          <div>
            <ul>
              {lines.map((line) => (
                <li key={line}>
                  <span>{line}</span>
                </li>
              ))}
            </ul>
          </div>
        </article>
      </section>
    </main>
  );
}
