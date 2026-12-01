/** Named constants of reading source text. */

/** The width of a two-character marker such as `//`, `/*`, `${` or `=>`. */
export const PAIR = 2;

/** The characters that, ending a line, say the statement goes on. */
export const CONTINUATION_ENDS: ReadonlySet<string> = new Set(['!', '%', '&', '(', '*', '+', ',', '-', '.', '/', ':', '<', '=', '>', '?', '[', '^', '{', '|', '~']);

/** The characters that, starting the next line, say the statement goes on. The empty string is the text's end. */
export const CONTINUATION_STARTS: ReadonlySet<string> = new Set(['', '%', '&', '(', '*', '+', ',', '-', '.', '/', ':', '<', '=', '>', '?', '[', '^', '`', '|']);

/** The characters after which a slash starts a regular expression rather than a division. */
export const REGEX_PRECEDERS: ReadonlySet<string> = new Set(['', '!', '%', '&', '(', '*', '+', ',', '-', ':', ';', '<', '=', '>', '?', '[', '^', '{', '|', '}', '~']);

/** The words after which a slash starts a regular expression. */
export const REGEX_WORDS: ReadonlySet<string> = new Set(['await', 'case', 'delete', 'do', 'else', 'in', 'instanceof', 'new', 'of', 'return', 'throw', 'typeof', 'void', 'yield']);

/** Each opening bracket and the bracket that closes it. */
export const CLOSERS: ReadonlyMap<string, string> = new Map([['(', ')'], ['[', ']'], ['{', '}']]);

/** The closing brackets. */
export const CLOSING_BRACKETS: ReadonlySet<string> = new Set([')', ']', '}']);

/** The brackets that a top-level walk counts as nesting, besides a kept brace. */
export const NESTING_OPENERS: ReadonlySet<string> = new Set(['(', '[']);

/** The quote marks of a string literal. */
export const QUOTE_MARKS: ReadonlySet<string> = new Set(['"', "'"]);

/** A string literal in single or double quotes, which never spans a line. */
export const QUOTED = /'(?:[^'\\\n]|\\.)*'|"(?:[^"\\\n]|\\.)*"/vy;

/** A regular expression literal with its flags. */
export const REGEX_LITERAL = /\/(?:[^\/\\\[\n]|\\.|\[(?:[^\]\\\n]|\\.)*\])+\/[a-z]*/vy;

/** The text of a template literal up to its end or its next substitution. */
export const TEMPLATE_TEXT = /(?:[^`\\$]|\\[^]|\$(?!\{))*/vy;
