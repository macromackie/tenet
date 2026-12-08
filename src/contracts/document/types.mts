/** Types for parsed contract documents, headings, layouts, and pack stamping. */
import type { Option } from 'effect';
import type { Clause, ContractChange, Kind, TextLine } from '../vocabulary/index.mts';

/** The checked frontmatter keys of a `CONTRACT.md`. */
export type Frontmatter = Readonly<{
  description: string;
  governs: readonly string[];
  kind: Option.Option<Kind>;
  name: string;
  pack: Option.Option<string>;
}>;

/** A parsed `CONTRACT.md`: its frontmatter, title, introduction, and clauses in document order. */
export type Document = Readonly<{
  clauses: readonly Clause[];
  description: string;
  governs: readonly string[];
  intro: string;
  kind: Option.Option<Kind>;
  name: string;
  pack: Option.Option<string>;
  title: string;
}>;

/** Heading level of a document title (`1`) or clause (`2`). */
export type HeadingLevel = 1 | 2;

/** A first- or second-level heading outside fenced code blocks. `index` is the 0-based line index. */
export type Heading = Readonly<{
  index: number;
  level: HeadingLevel;
  text: string;
}>;

/** The line ending style detected in a document. */
export type LineEnding = '\n' | '\r\n';

/** One replacement of a half-open character range in a document. */
export type TextSplice = Readonly<{
  end: number;
  start: number;
  text: string;
}>;

/** A document split into lines alongside its parsed form, headings, and detected line ending. */
export type DocumentLayout = Readonly<{
  document: Document;
  headings: readonly Heading[];
  lines: readonly TextLine[];
  newline: LineEnding;
  text: string;
}>;

/** The `create` payload of a `ContractChange`. */
export type CreateContract = Extract<ContractChange, { readonly create: unknown }>['create'];

/** The `replace_clause` payload of a `ContractChange`. */
export type ReplaceClause = Extract<ContractChange, { readonly replace_clause: unknown }>['replace_clause'];
