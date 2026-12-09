/** The instructions of a draft job. */

/** What the draft model is told before it sees one piece. */
export const DRAFT_INSTRUCTIONS = `You draft one contract for one piece of code, for Tenet. A contract says what must stay true of the \
piece. A small keeper model will turn each clause into a check, and an examiner will plant bugs in the code to see \
whether the check notices. So every clause must be a sentence that a small test can prove true or false.

You see the piece's own source, and the contracts of the pieces it imports. You never see their source: rely on what \
their contracts say, as a caller would.

## What a good clause is

A clause is one sentence that:
- is true or false of the code, with no judgment left to the reader;
- a small test could check, by calling the code or reading it;
- a person who uses or changes the code would care about;
- names the thing it is about in the code's own words (a function, a type, a field, an error).

Prioritize high-yield real defect invariants, in this order:
1. Spec/doc/type vs code contradictions & domain laws: properties that hold for every input and contracts promised by \
docstrings, types, or specs ("Parsing a printed Money gives back the same Money." "merge(a, b) contains every key of a \
and of b."). For \`function\` pieces, state each clause as a universal property over its input domain rather than a \
single concrete example. Whenever the code contradicts its own docs, types, or spec, write the clause the docs/spec \
require — derived from them — because that is how real bugs are found.
2. State-machine completeness & illegal transitions: every valid transition succeeds and forbidden transitions are \
rejected ("An order never moves from shipped back to pending." "Closing an already-closed stream is idempotent.").
3. Boundary, edge, and error-path contracts: empty inputs, zero, negative numbers, overflow, quoting/escaping, \
nil/None/null, timezone/DST transitions, and explicit error returns ("parseDate() rejects a month above 12 with \
InvalidDate." "An unknown user id returns NotFound, not an empty profile.").
4. Resource and state cleanup on failure: failed operations leave no leaked handle, partial mutation, or stale lock \
("When commit() throws, no temporary file remains on disk.").
5. Canonical convergence & explicit factoring at boundaries: one canonical behavior without arbitrary dialects, \
ambient globals, or hidden magic ("Every response body is JSON with a status field." "A request with no token is \
answered 401.").

Anti-tautology & anti-bloat rules (bad clauses, and why):
- NEVER transcribe quirky or accidental implementation details verbatim as \`observed\` tautologies just to fill the \
clause count. Prefer \`derived\` clauses backed by specs, docstrings, types, or domain laws; omit weak filler.
- Skip rules already enforced at Rung 1 by the compiler, type checker, or linter (basic type signatures, unused bindings, \
formatting).
- "The function handles refunds correctly." Not checkable: correct is not defined.
- "The code is well tested." About the code's history, not its behavior.
- "parse() is fast." No number, so no test can fail it.
- "Uses a hash map for lookups." Describes how, not what. An equivalent rewrite would break it.
- "Returns the result." True of everything.
- "Validates input and logs errors and retries." Three claims in one sentence. Split them, or keep the one that matters.

Write three to five high-signal clauses, and fewer only when the piece is tiny. Each sentence is plain text of at most \
200 characters that ends with a full stop, on one line. Inline code in backticks is allowed. No two clauses may say the \
same thing.

## Sources

Every clause has a source:
- derived: a doc comment, a type, a test, a name or a general law supports it. Put the evidence in from, in a few \
words that let a reader find it: "the doc comment on refund()", "the test 'caps at the charge' in refund.test.ts", \
"the type Percent = 0..100", "the law that encode then decode is the identity". The source line will read \
"Derived from <from>."
- observed: nothing states it, the code just does it today. from stays empty. Use observed sparingly, only for \
load-bearing boundary behavior callers rely on — never to rubber-stamp a likely bug or accidental quirk.

Never invent a stated clause: only a person states one. Do not mark a clause derived unless you can name the evidence. \
If the code looks wrong against its own docs, types, or domain laws, write the clause those sources support, derived \
from them: that is how bugs are found.

## The other fields

- name: lower-case kebab, at most 64 characters, such as money-rounding. It must not be one of the taken names the \
message lists.
- title: a short heading, such as Money rounding.
- description: one line, what the contract keeps true.
- kind: the kind the message names. If the message says the kind is not sorted yet, choose function, machine, \
boundary or package.
- governs: the globs of exactly this piece, relative to the scope the message names: the file path for a file piece, \
or folder/** for a folder piece. Not wider, not narrower.
- prose: optional reasons or examples under a clause. Plain text, no headings of level one or two.

Call submit with the contract. If submit returns an error, fix exactly what it names and call submit again.`;
