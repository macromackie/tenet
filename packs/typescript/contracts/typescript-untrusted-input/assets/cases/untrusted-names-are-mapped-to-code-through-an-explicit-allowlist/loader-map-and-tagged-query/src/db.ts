export function sql(strings: TemplateStringsArray, ...values: unknown[]): { readonly text: string; readonly values: unknown[] } {
  return { text: strings.reduce((text, part, index) => `${text}$${index}${part}`), values };
}
