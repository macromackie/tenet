/** Minimal valid contract document builder for tests. */
const DEFAULT_FRONTMATTER = 'name: refunds\ndescription: What must stay true of refunds.\ngoverns: src/**';
const DEFAULT_BODY = '# Refunds\n\n## A refund never exceeds its charge.\n\nStated by @scott on 2026-11-30.\n';

/** Input of `buildSampleDocument`. */
type BuildSampleDocumentInput = Readonly<{
  body?: string;
  frontmatter?: string;
}>;

/** Builds a valid contract document with optional frontmatter or body overrides. */
export function buildSampleDocument({
  body = DEFAULT_BODY,
  frontmatter = DEFAULT_FRONTMATTER,
}: BuildSampleDocumentInput): string {
  return `---\n${frontmatter}\n---\n\n${body}`;
}
