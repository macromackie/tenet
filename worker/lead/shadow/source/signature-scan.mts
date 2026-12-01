/** The top-level walk that keeps a module's declarations and doc comments and hides every body. */
import { Option } from 'effect';
import { CLOSING_BRACKETS, CONTINUATION_ENDS, NESTING_OPENERS, PAIR } from './constants.mts';
import { SourceCursor } from './source-cursor.mts';
import type { GroupEnd } from './types.mts';

/** What a module shows without its bodies: `signature` keeps comments, `code` leaves them out. */
type SourceView = { readonly code: string; readonly signature: string };

/** Input of the `SignatureScan` constructor. */
type SignatureScanInput = { readonly text: string };

type AdvanceInput = { readonly at: number };
type AdvanceCodeInput = AdvanceInput;
type OpenBraceInput = AdvanceInput;
type IsInitializerInput = AdvanceInput;
type HideInitializerInput = AdvanceInput;
type HideArrowBodyInput = AdvanceInput;
type HideStatementInput = AdvanceInput;
type KeepTokenInput = AdvanceInput & { readonly end: number; readonly kind: 'comment' | 'literal' };
type HideGroupInput = AdvanceInput & { readonly end: GroupEnd; readonly shown: string };
type KeepCharInput = { readonly char: string };
type TrackDepthInput = KeepCharInput;
type IsStatementEndInput = KeepCharInput;
type AddCodeInput = { readonly text: string };

/** What stands for a hidden body or initializer. */
const HIDDEN = '…';

/** A statement whose braces hold types, names or members, never code. */
const KEEPS_BRACES = /^(?:export\s+)?(?:declare\s+)?(?:(?:type|interface|enum)\b|(?:import|export)(?:\s+type)?(?:\s+[\w$]+\s*,)?$)/v;

/** A statement that declares a type, whose `=>` is part of a type. */
const DECLARES_TYPE = /^(?:export\s+)?(?:declare\s+)?(?:type|interface)\b/v;

/** A statement that binds a value, whose initializer is hidden. */
const BINDS_VALUE = /^(?:export\s+)?(?:const|let|var)\s/v;

/** A word that marks code, so braces after it are never kept. */
const HAS_CODE = /\b(?:class|function)\b|=>/v;

/** An `=` that is part of another operator: `==`, `=>`, `!=`, `<=` or `>=`, seen with the characters around it. */
const OTHER_OPERATOR = /^.=[=>]|^[!<=>]=/v;

/** The start of an initializer that is a function: its parameters and return type, up to its body or its `=>`. */
const FUNCTION_HEADER = /^\s*(?:async\s+)?(?:function\s*\*?\s*[\w$]*\s*\([^\(\)]*\)[^\{=;]*(?=\{)|(?:\([^\(\)]*\)|[\w$]+)(?:\s*:[^=;\{\}]*?)?\s*(?==>))/v;

const SPACE = /\s/v;

/**
 * Walks a module once. Comments and code at the top level are kept. A brace block is kept only for a type, an
 * interface, an enum or an import or export list. Every other block, the initializer of a binding, and the expression
 * body of an arrow are replaced by `…`. Text that does not tokenize, or brackets that do not match, give none, so a
 * body never leaks through a misread.
 */
export class SignatureScan {
  readonly #cursor: SourceCursor;
  readonly #text: string;
  readonly #code: string[] = [];
  readonly #signature: string[] = [];
  readonly #state: { after: string; depth: number; isFailed: boolean; statement: string } = { after: '', depth: 0, isFailed: false, statement: '' };

  constructor({ text }: SignatureScanInput) {
    this.#text = text;
    this.#cursor = new SourceCursor({ text });
  }

  /** The module's view, or none when it cannot be read safely. */
  readView(): Option.Option<SourceView> {
    let at = 0;

    while (at < this.#text.length && !this.#state.isFailed) {
      at = this.#advance({ at });
    }

    if (this.#state.isFailed || this.#state.depth !== 0) {
      return Option.none();
    }

    const code = this.#code.join('');
    const signature = this.#signature.join('');

    return Option.some({ code, signature });
  }

  #advance({ at }: AdvanceInput): number {
    const token = this.#cursor.readToken({ after: this.#state.after, at });

    switch (token.kind) {
      case 'code': {
        return this.#advanceCode({ at });
      }
      case 'open': {
        this.#state.isFailed = true;

        return at;
      }
      case 'comment':
      case 'literal': {
        return this.#keepToken({ at, end: token.end, kind: token.kind });
      }
    }
  }

  #keepToken({ at, end, kind }: KeepTokenInput): number {
    const text = this.#text.slice(at, end);

    this.#signature.push(text);

    if (kind === 'literal') {
      this.#addCode({ text });

      this.#state.after = 'a';
    }

    return end;
  }

  #advanceCode({ at }: AdvanceCodeInput): number {
    const char = this.#text.charAt(at);
    const pair = this.#text.slice(at, at + PAIR);

    if (char === '{') {
      return this.#openBrace({ at });
    }

    if (pair === '=>' && this.#state.depth === 0 && !this.#isTypeDeclaration()) {
      return this.#hideArrowBody({ at });
    }

    if (char === '=' && this.#isInitializer({ at })) {
      return this.#hideInitializer({ at });
    }

    this.#keepChar({ char });

    return at + 1;
  }

  /** Whether the current statement declares a type, so an `=>` in it is part of the type. */
  #isTypeDeclaration(): boolean {
    const statement = this.#state.statement.trim();

    return DECLARES_TYPE.test(statement);
  }

  #keepChar({ char }: KeepCharInput): void {
    this.#addCode({ text: char });
    this.#signature.push(char);
    this.#trackDepth({ char });

    if (this.#isStatementEnd({ char })) {
      this.#state.statement = '';
    }

    if (!SPACE.test(char)) {
      this.#state.after = char;
    }
  }

  /** Whether a top-level `;`, or a line break after which the statement cannot go on, ends the statement. */
  #isStatementEnd({ char }: IsStatementEndInput): boolean {
    const isLineEnd = char === '\n' && !CONTINUATION_ENDS.has(this.#state.after);

    return this.#state.depth === 0 && (char === ';' || isLineEnd);
  }

  #trackDepth({ char }: TrackDepthInput): void {
    if (NESTING_OPENERS.has(char)) {
      this.#state.depth += 1;
    }

    if (CLOSING_BRACKETS.has(char)) {
      this.#state.depth -= 1;
    }

    if (this.#state.depth === 0 && char === '}') {
      this.#state.statement = '';
    }
  }

  #openBrace({ at }: OpenBraceInput): number {
    const statement = this.#state.statement.trim();
    const isKept = KEEPS_BRACES.test(statement) && !HAS_CODE.test(statement);
    const isBody = statement.endsWith('=>') || (this.#state.depth === 0 && !isKept);

    if (!isBody) {
      this.#keepChar({ char: '{' });

      this.#state.depth += 1;

      return at + 1;
    }

    const end = this.#cursor.findClose({ at });

    return this.#hideGroup({ at, end, shown: `{ ${HIDDEN} }` });
  }

  #isInitializer({ at }: IsInitializerInput): boolean {
    const around = this.#text.slice(at - 1, at + PAIR);
    const statement = this.#state.statement.trimStart();

    return this.#state.depth === 0 && BINDS_VALUE.test(statement) && !OTHER_OPERATOR.test(around);
  }

  /** Keeps `=` and a function's header when the initializer is a function, and hides the rest of the statement. */
  #hideInitializer({ at }: HideInitializerInput): number {
    this.#keepChar({ char: '=' });

    const start = at + 1;
    const rest = this.#text.slice(start);
    const header = FUNCTION_HEADER.exec(rest);

    if (header === null) {
      return this.#hideStatement({ at: start });
    }

    const [text] = header;

    this.#addCode({ text });
    this.#signature.push(text);

    return start + text.length;
  }

  /** Keeps `=>`, then hides a block body through the brace rule or an expression body up to the statement's end. */
  #hideArrowBody({ at }: HideArrowBodyInput): number {
    this.#keepChar({ char: '=' });
    this.#keepChar({ char: '>' });

    const body = at + PAIR;
    const next = this.#text.slice(body).trimStart();

    if (next.startsWith('{')) {
      return body;
    }

    return this.#hideStatement({ at: body });
  }

  /** Hides the rest of the statement from `at`: an initializer that is a value, or an arrow's expression body. */
  #hideStatement({ at }: HideStatementInput): number {
    const end = this.#cursor.findStatementEnd({ at });

    return this.#hideGroup({ at, end, shown: ` ${HIDDEN}` });
  }

  #hideGroup({ at, end, shown }: HideGroupInput): number {
    if (end.kind === 'open') {
      this.#state.isFailed = true;

      return at;
    }

    this.#addCode({ text: shown });
    this.#signature.push(shown);

    this.#state.after = '}';

    if (this.#state.depth === 0) {
      this.#state.statement = '';
    }

    return end.end;
  }

  #addCode({ text }: AddCodeInput): void {
    this.#code.push(text);

    this.#state.statement += text;
  }
}
