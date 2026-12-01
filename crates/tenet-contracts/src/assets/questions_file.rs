use std::{fs, path::Path};

use super::json_file::{build_asset_file, read_json, remove_file, render_json, write_text};
use crate::{
    CONTRACT_FILE,
    ContractChange,
    DraftClause,
    DropClause,
    FileChange,
    Problem,
    Question,
    QuestionEffect,
    QuestionKind,
    QuestionOption,
    Questions,
    QuestionsSchema,
    ReplaceClause,
    Source,
    answer_item,
    append_answer,
    apply_change,
    derive_clause_id,
    parse_document,
    read_notes,
    write_notes,
};

/// How many hex digits of the hash a question id keeps.
const ID_HEX_DIGITS: usize = 8;

/// The path of the open questions under a contract's `assets/` folder.
pub const QUESTIONS_FILE: &str = "questions.json";

/// Who answered a question, and on which day. The caller reads both, for example from git and
/// the clock.
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Answerer {
    pub by: String,
    pub on: String,
}

/// What answering a question changed. `clause` is the id of the clause the answer stated or
/// dropped, whose keeper sits the exam again, and `document` is the new `CONTRACT.md` when it
/// changed.
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct Answered {
    pub clause: Option<String>,
    pub document: Option<String>,
}

/// Store a question unless the same one is already open. Its `id` is recomputed from `kind`,
/// `clause` and `text`. Tells whether it was added.
#[inline]
pub fn add_question(
    root: &Path,
    directory: &str,
    question: &Question,
) -> Result<FileChange, Problem> {
    let mut stored = read_questions(root, directory)?.unwrap_or(Questions {
        questions: Vec::new(),
        schema: QuestionsSchema::V1,
    });
    let id = derive_question_id(question.kind, question.clause.as_deref(), &question.text);

    if stored.questions.iter().any(|open| open.id == id) {
        return Ok(FileChange::Unchanged);
    }

    stored.questions.push(Question {
        id,
        ..question.clone()
    });
    write_questions(root, directory, &stored)?;
    Ok(FileChange::Changed)
}

/// Answer the open question `id` of the contract folder `directory` with the option `key`.
///
/// The option's effect is applied: `state` adds or replaces the clause as stated by the
/// answerer, `drop` removes it, `note` changes nothing in the contract and its text goes into
/// the notes, and `fix` changes nothing. A line goes under `## Answers` in `notes.md`, and the
/// question leaves the file. Nothing is written unless every change is valid.
#[inline]
pub fn answer_question(
    root: &Path,
    directory: &str,
    id: &str,
    key: &str,
    answerer: &Answerer,
) -> Result<Answered, Problem> {
    let questions_path = format!("{directory}/assets/{QUESTIONS_FILE}");
    let mut stored = read_questions(root, directory)?.ok_or_else(|| {
        Problem::new(
            &questions_path,
            "the contract has no open questions".to_owned(),
        )
    })?;
    let position = stored
        .questions
        .iter()
        .position(|open| open.id == id)
        .ok_or_else(|| {
            Problem::new(
                &questions_path,
                format!("no open question has the id {id:?}"),
            )
        })?;
    let question = stored.questions.remove(position);
    let option = find_option(&questions_path, &question, key)?;
    let (change, clause) = change_of(root, directory, &question, &option.effect, answerer)?;
    let document_path = format!("{directory}/{CONTRACT_FILE}");
    let document = match &change {
        Some(edit) => {
            let current = read_document(root, &document_path)?;
            Some(apply_change(&document_path, Some(&current), edit)?)
        },
        None => None,
    };
    let notes_path = format!("{directory}/assets/notes.md");
    let notes = append_answer(
        &notes_path,
        read_notes(root, directory)?.as_deref(),
        &answer_item(
            &answerer.on,
            &answerer.by,
            &question.text,
            &answer_text(option),
        ),
    )?;

    if let Some(text) = &document {
        fs::write(root.join(&document_path), text)
            .map_err(|error| Problem::from_io(&document_path, &error))?;
    }

    write_notes(root, directory, &notes)?;
    write_questions(root, directory, &stored)?;
    Ok(Answered { clause, document })
}

/// The id of a question: `q-` and the first 8 hex characters of the BLAKE3 hash of its kind,
/// clause and text, joined by NUL. An absent clause is empty.
#[inline]
#[must_use]
pub fn derive_question_id(kind: QuestionKind, clause: Option<&str>, text: &str) -> String {
    let kind_name = serde_json::to_value(kind)
        .ok()
        .and_then(|value| value.as_str().map(str::to_owned))
        .unwrap_or_default();
    let input = format!("{kind_name}\0{}\0{text}", clause.unwrap_or_default());
    let hex = blake3::hash(input.as_bytes()).to_hex();
    format!("q-{}", hex.get(..ID_HEX_DIGITS).unwrap_or_default())
}

/// Read `assets/questions.json` of the contract folder `directory`, or `None` when there is none.
#[inline]
pub fn read_questions(root: &Path, directory: &str) -> Result<Option<Questions>, Problem> {
    read_json(&build_asset_file(root, directory, QUESTIONS_FILE))
}

/// Write `assets/questions.json` of the contract folder `directory`. An empty list removes the
/// file.
#[inline]
pub fn write_questions(root: &Path, directory: &str, questions: &Questions) -> Result<(), Problem> {
    let file = build_asset_file(root, directory, QUESTIONS_FILE);

    if questions.questions.is_empty() {
        return remove_file(&file);
    }

    write_text(&file, &render_json(questions))
}

fn answer_text(option: &QuestionOption) -> String {
    match &option.effect {
        QuestionEffect::Note { text } => format!("{} Note: {text}", option.label),
        QuestionEffect::Drop {} | QuestionEffect::Fix {} | QuestionEffect::State { .. } => {
            option.label.clone()
        },
    }
}

/// The contract change an effect makes, and the id of the clause it states or drops.
fn change_of(
    root: &Path,
    directory: &str,
    question: &Question,
    effect: &QuestionEffect,
    answerer: &Answerer,
) -> Result<(Option<ContractChange>, Option<String>), Problem> {
    let path = format!("{directory}/{CONTRACT_FILE}");

    match effect {
        QuestionEffect::Fix {} | QuestionEffect::Note { .. } => Ok((None, None)),
        QuestionEffect::Drop {} => {
            let id = question.clause.clone().ok_or_else(|| {
                Problem::new(
                    &path,
                    format!("the question {:?} names no clause to drop", question.id),
                )
            })?;
            Ok((
                Some(ContractChange::DropClause(DropClause { id: id.clone() })),
                Some(id),
            ))
        },
        QuestionEffect::State { sentence } => {
            let source = Source::Stated {
                by: Some(answerer.by.clone()),
                on: Some(answerer.on.clone()),
            };
            let text = read_document(root, &path)?;
            let document = parse_document(&path, &text)?;
            let existing = question
                .clause
                .as_ref()
                .filter(|id| document.clauses.iter().any(|clause| clause.id == **id));
            let change = match existing {
                Some(id) => {
                    ContractChange::ReplaceClause(ReplaceClause {
                        id: id.clone(),
                        sentence: sentence.clone(),
                        source,
                    })
                },
                None => {
                    ContractChange::AddClause(DraftClause {
                        prose: None,
                        sentence: sentence.clone(),
                        source,
                    })
                },
            };
            Ok((Some(change), Some(derive_clause_id(sentence))))
        },
    }
}

fn find_option<'question>(
    path: &str,
    question: &'question Question,
    key: &str,
) -> Result<&'question QuestionOption, Problem> {
    question
        .options
        .iter()
        .find(|option| option.key == key)
        .ok_or_else(|| {
            let keys: Vec<&str> = question
                .options
                .iter()
                .map(|option| option.key.as_str())
                .collect();
            Problem::new(
                path,
                format!("the question {:?} has no option {key:?}", question.id),
            )
            .with_help(&format!("Answer with one of: {:#}.", keys.join(", ")))
        })
}

fn read_document(root: &Path, path: &str) -> Result<String, Problem> {
    fs::read_to_string(root.join(path)).map_err(|error| Problem::from_io(path, &error))
}
