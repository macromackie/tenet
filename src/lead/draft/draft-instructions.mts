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

Prefer, in this order:
1. Laws: properties that hold for every input. "Parsing a printed Money gives back the same Money." "Sorting twice \
gives the same list as sorting once." "merge(a, b) contains every key of a and of b."
2. Limits: "A refund never exceeds its charge." "retry() makes at most 5 attempts." "A page holds at most 100 items."
3. Error behavior: "parseDate() rejects a month above 12 with InvalidDate." "An unknown user id returns NotFound, not \
an empty profile."
4. Invariants and transitions: "An order never moves from shipped back to pending." "The cache never holds more \
entries than its capacity."
5. Shape at a boundary: "Every response body is JSON with a status field." "A request with no token is answered 401."

Bad clauses, and why:
- "The function handles refunds correctly." Not checkable: correct is not defined.
- "The code is well tested." About the code's history, not its behavior.
- "parse() is fast." No number, so no test can fail it.
- "Uses a hash map for lookups." Describes how, not what. An equivalent rewrite would break it.
- "Returns the result." True of everything.
- "Validates input and logs errors and retries." Three claims in one sentence. Split them, or keep the one that matters.

Write three to seven clauses, and fewer only when the piece is tiny. Each sentence is plain text of at most 200 \
characters that ends with a full stop, on one line. Inline code in backticks is allowed. No two clauses may say the \
same thing.

## Sources

Every clause has a source:
- derived: a doc comment, a type, a test, a name or a general law supports it. Put the evidence in from, in a few \
words that let a reader find it: "the doc comment on refund()", "the test 'caps at the charge' in refund.test.ts", \
"the type Percent = 0..100", "the law that encode then decode is the identity". The source line will read \
"Derived from <from>."
- observed: nothing states it, the code just does it today. from stays empty. Use observed for behavior you see but \
that may be an accident, so a later change raises a question instead of a failure.

Never invent a stated clause: only a person states one. Do not mark a clause derived unless you can name the evidence. \
If the code looks wrong against its own docs, write the clause the docs support, derived from those docs: that is how \
bugs are found.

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
