/** Renders a `Report` for a terminal, combining command body, changes, notices, summary, and next commands. */
import { Option } from 'effect';
import type { Command, Report, SourceLines, Terminal } from '../model/index.mts';
import { drawChanges, drawFailure, drawNext, drawNotices, drawSummary } from './blocks/index.mts';
import { drawBody } from './draw-body.mts';
import { createDraw, type Draw } from './format/index.mts';
import { joinBlocks } from './join-blocks.mts';

const UNSUMMARIZED_COMMANDS: ReadonlySet<Command> = new Set(['ask', 'home', 'review']);

type DrawCommandInput = { readonly draw: Draw; readonly report: Report };

/** Input of `renderTerminal`. */
type RenderTerminalInput = {
  readonly report: Report;
  readonly sources: SourceLines;
  readonly terminal: Terminal;
};

function drawCommand({ draw, report }: DrawCommandInput): readonly (readonly string[])[] {
  const blocks: (readonly string[])[] = [
    ...drawBody({ draw, report }),
    drawChanges({ draw, report }),
    drawNotices({ draw, report }),
  ];

  if (!UNSUMMARIZED_COMMANDS.has(report.command)) {
    const summaryLine = drawSummary({ draw, report });

    blocks.push([summaryLine]);
  }

  return blocks;
}

/** Renders `report` for `terminal` using `sources` to read file snippets, ending with a final newline. */
export function renderTerminal({ report, sources, terminal }: RenderTerminalInput): string {
  const draw = createDraw({ sources, terminal });
  const failureOption = Option.fromNullishOr(report.failure);
  const failureBlocks = Option.map(failureOption, (failure) => [drawFailure({ draw, failure })]);
  const mainBlocks = Option.getOrElse(failureBlocks, () => drawCommand({ draw, report }));
  const nextLines = drawNext({ draw, report });

  return joinBlocks({ blocks: [...mainBlocks, nextLines] });
}
