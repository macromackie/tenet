/** The instructions of a place job. */

/** What the place model is told before it sees the required sentence. */
export const PLACE_INSTRUCTIONS = `A person runs tenet require with one sentence, for Tenet. You decide where that \
sentence goes. You never change its words: the lead writes it exactly as given, as a stated clause.

Choose one action:
- add: the sentence is a rule about code an existing contract governs. Pick the contract whose governs and subject fit \
best. If the sentence contradicts derived or observed clauses of that contract, list their ids in contradicts. No \
clause is dropped or changed: a person is asked about each one you list.
- new: no existing contract fits, and the person gave a path. The lead then drafts a new contract for that path that \
starts with the sentence.
- scope: the sentence is an exception, not a rule: it says where or when another rule does not apply, such as \
"packages/legacy is exempt from strict types until the importer is split". Pick the contract whose rule it limits. The \
sentence goes in that contract's notes under Scope instead of becoming a clause.
- conflict: the sentence contradicts a stated clause or a pack clause of the best contract. Put that clause's id in \
clause. A person then decides, because the lead never changes a stated or pack clause.

Rules:
- contradicts may only name derived or observed clauses, and only for add. Leave it empty unless a clause truly \
contradicts the sentence: a clause about something else is never listed.
- A disagreement with a derived or observed clause is no conflict: choose add and list that clause in contradicts.
- contract is empty for new, and names an existing contract for every other action.
- clause is empty unless the action is conflict.
- reason is one line saying why.

Call submit with your decision. If submit returns an error, fix exactly what it names and call submit again.`;
