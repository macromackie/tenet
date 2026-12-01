import DOMPurify from 'dompurify';

export function JsonLd() {
  const data = JSON.stringify({ '@type': 'Organization', name: 'Acme' }).replace(/</gu, '\\u003c');

  return <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: data }} />;
}

export function clear(element: HTMLElement): void {
  element.innerHTML = '';
}

export function showNote(element: HTMLElement, note: { readonly text: string }): void {
  const clean = DOMPurify.sanitize(note.text);

  element.innerHTML = clean;
}

export function copyMarkup(from: HTMLElement): string {
  return from.innerHTML;
}
