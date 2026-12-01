use alloc::collections::BTreeMap;

use tenet_contracts::{
    Receipt,
    ReceiptEntry,
    ReceiptSchema,
    add_question,
    derive_question_id,
    read_receipt,
    write_receipt,
};
use tenet_report::Action;
use tenet_worker::{QuestionAsked, ReceiptUpdate};

use super::Fold;
use crate::failure::build_document_failure;

/// What a new receipt entry did to a clause's entry `before`: its exam passed or failed, its exam
/// was dropped so the clause is examined again, or its checks were recorded.
fn describe_receipt_change(before: Option<&ReceiptEntry>, entry: &ReceiptEntry) -> &'static str {
    match entry.exam.as_ref().map(|exam| exam.has_passed) {
        Some(true) => "the keeper passed its exam",
        Some(false) => "the keeper failed its exam",
        None if before.is_some_and(|found| found.exam.is_some()) => "dropped the clause's exam",
        None => "recorded the clause's checks",
    }
}

impl Fold<'_> {
    /// Store a question unless the same one is open, and remember that this run raised it.
    pub(super) fn record_question(&mut self, asked: QuestionAsked) {
        let Some(directory) = self.find_directory(&asked.contract) else {
            return;
        };

        if let Err(problem) = add_question(self.context.read_root(), &directory, &asked.question) {
            self.fail(*build_document_failure(&problem));

            return;
        }

        let question = &asked.question;
        let id = derive_question_id(question.kind, question.clause.as_deref(), &question.text);
        let _added: bool = self.raised_questions.insert((asked.contract, id));
    }

    /// Store a clause's new receipt entry. A verdict of that clause that arrived earlier is no
    /// longer cached, since it was decided under the old entry.
    pub(super) fn record_receipt(&mut self, update: ReceiptUpdate) {
        let Some(directory) = self.find_directory(&update.contract) else {
            return;
        };
        let root = self.context.read_root().to_path_buf();
        let found = match read_receipt(&root, &directory) {
            Ok(found) => found,
            Err(problem) => {
                self.fail(*build_document_failure(&problem));

                return;
            },
        };
        let action = if found.is_some() {
            Action::Updated
        } else {
            Action::Created
        };
        let mut receipt = found.unwrap_or_else(|| {
            Receipt {
                clauses: BTreeMap::new(),
                contract: update.contract.clone(),
                pack: None,
                schema: ReceiptSchema::V1,
            }
        });
        let what = describe_receipt_change(receipt.clauses.get(&update.clause), &update.entry);
        let at = (update.contract.clone(), update.clause.clone());

        if let Some(decision) = self.decisions.get_mut(&at) {
            decision.is_cacheable = false;
        }

        drop(receipt.clauses.insert(update.clause, update.entry));

        if let Err(problem) = write_receipt(&root, &directory, &receipt) {
            self.fail(*build_document_failure(&problem));

            return;
        }

        self.record(
            &format!("{directory}/assets/receipt.json"),
            action,
            what.to_owned(),
            None,
        );
        let _added: bool = self.touched_contracts.insert(update.contract);
    }

    /// Record a file the worker wrote under an assets folder.
    pub(super) fn record_write(&mut self, path: &str) {
        let action = if self.known_files.contains(path) {
            Action::Updated
        } else {
            Action::Created
        };
        self.record(path, action, "generated".to_owned(), None);
    }
}
