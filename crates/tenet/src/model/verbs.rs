//! The seven verbs.

use super::{Argument, Example, Spec, Verb};

/// The seven verbs, in the order the help and the reference list them.
pub(crate) const VERBS: [Spec; 7] = [SCAN, CHECK, FIX, REVIEW, REQUIRE, ASK, IMPROVE];

const SCAN: Spec = Spec {
    arguments: &[Argument {
        allows_many: true,
        help: "Scan only the code under this path.",
        is_required: false,
        name: "path",
    }],
    examples: &[
        Example {
            command: "tenet scan",
            why: "Draft contracts for the whole project and examine their keepers.",
        },
        Example {
            command: "tenet scan packages/api",
            why: "Scan one folder.",
        },
    ],
    name: "scan",
    summary: "Sorts code into pieces, drafts contracts, appoints and examines keepers, syncs the \
              pack, and reports violations and proposed splits.",
    verb: Verb::Scan,
    who: "Lead, examiner, keepers",
};

const CHECK: Spec = Spec {
    arguments: &[Argument {
        allows_many: true,
        help: "A path, to check only the contracts that govern a file under it, or a contract \
               name.",
        is_required: false,
        name: "target",
    }],
    examples: &[
        Example {
            command: "tenet check",
            why: "Check the contracts whose code changed.",
        },
        Example {
            command: "tenet check --all",
            why: "Check every contract.",
        },
        Example {
            command: "tenet check refunds",
            why: "Check one contract.",
        },
    ],
    name: "check",
    summary: "Asks every keeper whose code changed whether its contract still holds.",
    verb: Verb::Check,
    who: "Scripts first, then keepers",
};

const FIX: Spec = Spec {
    arguments: &[Argument {
        allows_many: false,
        help: "The contract or the path to repair.",
        is_required: false,
        name: "target",
    }],
    examples: &[
        Example {
            command: "tenet fix",
            why: "Repair every violated clause.",
        },
        Example {
            command: "tenet fix api-timeouts",
            why: "Repair one contract.",
        },
    ],
    name: "fix",
    summary: "Repairs violated clauses with patches that every affected keeper accepts.",
    verb: Verb::Fix,
    who: "Lead, keepers",
};

const REVIEW: Spec = Spec {
    arguments: &[
        Argument {
            allows_many: false,
            help: "The id of the question to answer.",
            is_required: false,
            name: "question",
        },
        Argument {
            allows_many: false,
            help: "The key of the option to choose.",
            is_required: false,
            name: "answer",
        },
    ],
    examples: &[
        Example {
            command: "tenet review",
            why: "Walk the open questions one at a time.",
        },
        Example {
            command: "tenet review q-3fa9c1d2 y",
            why: "Answer one question without a prompt.",
        },
        Example {
            command: "tenet review --json",
            why: "List the open questions.",
        },
    ],
    name: "review",
    summary: "Walks the open questions one at a time, or answers one.",
    verb: Verb::Review,
    who: "Nobody",
};

const REQUIRE: Spec = Spec {
    arguments: &[
        Argument {
            allows_many: false,
            help: "The clause: one sentence that ends with a full stop.",
            is_required: true,
            name: "sentence",
        },
        Argument {
            allows_many: false,
            help: "The code the clause is about.",
            is_required: false,
            name: "path",
        },
    ],
    examples: &[Example {
        command: "tenet require \"A refund never exceeds its charge.\" packages/billing",
        why: "State a clause for the billing code.",
    }],
    name: "require",
    summary: "Adds a stated clause to the right contract, or starts a new contract.",
    verb: Verb::Require,
    who: "Lead, keeper",
};

const ASK: Spec = Spec {
    arguments: &[
        Argument {
            allows_many: false,
            help: "The contract whose keeper answers.",
            is_required: true,
            name: "contract",
        },
        Argument {
            allows_many: false,
            help: "What to ask. With no question, the keeper explains the state of its contract.",
            is_required: false,
            name: "question",
        },
    ],
    examples: &[
        Example {
            command: "tenet ask refunds \"Can I round refunds to the nearest cent?\"",
            why: "Ask before you write the code.",
        },
        Example {
            command: "tenet ask refunds",
            why: "Hear the state of a contract.",
        },
    ],
    name: "ask",
    summary: "Talks to a keeper. With no question, the keeper explains the state of its contract.",
    verb: Verb::Ask,
    who: "Keeper",
};

const IMPROVE: Spec = Spec {
    arguments: &[Argument {
        allows_many: true,
        help: "Improve only the code under this path.",
        is_required: false,
        name: "path",
    }],
    examples: &[Example {
        command: "tenet improve --budget 5",
        why: "Improve the weakest pieces for at most five dollars.",
    }],
    name: "improve",
    summary: "Runs the whole loop on the weakest piece first, within a budget.",
    verb: Verb::Improve,
    who: "Lead, examiner, keepers",
};
