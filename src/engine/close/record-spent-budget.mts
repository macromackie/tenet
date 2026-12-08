/** Recording a spent budget as either a `budget` failure (when 0 contracts were covered) or a plain notice. */
import type { Reason } from '../../contracts/index.mts';
import type { ContractReport } from '../../report/index.mts';
import { chooseForm } from '../choose-form.mts';
import { countItems } from '../count-items.mts';
import { buildFailure } from '../failure/index.mts';
import type { FoldHandle } from '../fold/index.mts';

/** One cent, in dollars. */
const CENT_USD = 0.01;

/** Decimal places printed for dollar budgets of one cent or more. */
const DOLLAR_DECIMALS = 2;

const UNDONE_REASONS: ReadonlySet<Reason> = new Set(['budget', 'exam_failed', 'not_examined']);

/** Input of `recordSpentBudget`. */
type RecordSpentBudgetInput = Readonly<{
  budget: number;
  contracts: readonly ContractReport[];
  fold: FoldHandle;
  isCancelled: boolean;
  notices: readonly string[];
}>;

type FormatBudgetInput = Readonly<{ budget: number }>;
type RenderSpentNoticeInput = Readonly<{ budget: number; contracts: readonly ContractReport[] }>;

function formatBudget({ budget }: FormatBudgetInput): string {
  if (budget < CENT_USD) {
    const shown = budget.toString();

    return `$${shown}`;
  }

  const fixed = budget.toFixed(DOLLAR_DECIMALS);

  return `$${fixed}`;
}

function renderSpentNotice({ budget, contracts }: RenderSpentNoticeInput): string {
  const undone = contracts
    .flatMap((contract) => contract.clauses)
    .filter((clause) => clause.source.type !== 'pack')
    .filter((clause) => clause.reason !== undefined && UNDONE_REASONS.has(clause.reason)).length;

  const noun = countItems({ noun: 'clause', number: undone });
  const verb = chooseForm({ many: 'have', number: undone, one: 'has' });
  const formattedBudget = formatBudget({ budget });

  return `The budget of ${formattedBudget} was spent before the run finished. ${noun} ${verb} no verdict or no passed exam. Raise it with --budget and run the command again.`;
}

/**
 * Records a spent budget: attaches a `budget` failure when no contract was drafted or checked before stopping (unless
 * cancelled), else returns `notices` with a plain notice naming how many clauses remain undone.
 */
export function recordSpentBudget({
  budget,
  contracts,
  fold,
  isCancelled,
  notices,
}: RecordSpentBudgetInput): readonly string[] {
  if (contracts.length === 0 && !isCancelled) {
    const formattedBudget = formatBudget({ budget });
    const message = `The budget of ${formattedBudget} was spent before any contract could be drafted or checked.`;

    const failure = buildFailure({
      code: 'budget',
      help: 'Raise the budget with --budget and run the command again.',
      message,
    });

    fold.fail({ failure });

    return notices;
  }

  const notice = renderSpentNotice({ budget, contracts });

  return [...notices, notice];
}
