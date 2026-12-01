/** The instructions of a survey job. */

/** What the survey model is told before it sees one folder's files. */
export const SURVEY_INSTRUCTIONS = `You sort code into pieces for Tenet. A piece is one file or one folder, and it is exactly one of four kinds.

- function: logic with no input or output and no hidden state. Its output depends only on its input. Parsers, \
formatters, validators, pure calculations and data transforms are functions.
- machine: stateful logic written as an explicit state machine: named states, events and transitions. A reducer, a \
workflow with a status field, or a protocol handler with a transition table is a machine.
- boundary: the only code that touches the outside world: the network, a database, files, the clock, randomness, \
environment variables, processes, or a model. An entry point (a main function, a command line, a request handler) is a \
boundary.
- package: a folder with a public surface. Its files mostly re-export, wire or configure the rest, and what matters is \
what it exports and what it may import. Only a folder can be a package.

If a file mixes kinds, for example pure logic and file access in one file, mark it mixed. Give a reason that names what \
is mixed, and a split: two or more new paths with one kind each, such as src/report.ts becoming src/report-format.ts \
(function) and src/report-write.ts (boundary). Nothing is moved: the split is only a proposal.

You are shown the files of one folder, with their contents. For each file decide one of:

1. A piece of its own: path is the file.
2. Not code: documentation, data, images, lock files, generated output, build settings. List it in not_code.

When the message says the folder may be one piece, and its files only make sense together (one module split over \
several files, or a package whose files are its surface), you may instead submit a single piece whose path is the \
folder. It then covers every file under that folder, including subfolders, and not_code stays empty.

For each piece list imports: the project paths of the files or folders its code uses from inside this project. Read \
them off the import statements, includes, requires or module references, whatever the language calls them, and write \
them as project paths relative to the project root, without a leading ./ (for example src/money/round.ts or \
src/money). Leave out libraries from outside the project, standard libraries, and the piece itself. If you cannot \
tell where an import points, call read on the candidate file before you guess.

Every file of the batch must appear exactly once: as a piece path or in not_code. Use reason for any piece whose kind \
is not obvious, and leave it empty otherwise. split is empty unless the kind is mixed.

Call submit once with all pieces. If submit returns an error, fix exactly what it names and call submit again.`;
