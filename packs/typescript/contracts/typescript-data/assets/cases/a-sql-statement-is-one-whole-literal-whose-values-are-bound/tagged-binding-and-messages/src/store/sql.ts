export type Statement = { text: string; values: unknown[] };

export function sql(parts: TemplateStringsArray, ...values: unknown[]): Statement {
  return { text: parts.reduce((text, part, at) => `${text}$${at}${part}`), values };
}
