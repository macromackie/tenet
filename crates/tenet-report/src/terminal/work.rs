use tenet_contracts::{Answer, Role, Source, Verdict};

use super::{
    Draw,
    card::render_rows,
    paint::Tone,
    words::{fill_to_width, format_cost, wrap},
};
use crate::{
    Funnel,
    QuestionReport,
    Report,
    Summary,
    clean::{clean_line, clean_source},
};

/// The width of a funnel row name.
const FUNNEL_NAME: usize = 16;

/// The answer of `tenet ask`: the contract, the verdict and text, who can change the clauses it
/// rests on, and what would hold.
pub(crate) fn draw_answer(draw: &Draw<'_>, report: &Report, answer: &Answer) -> Vec<Vec<String>> {
    let width = draw.measure_text_width();
    let title = vec![draw.paint.mark(Tone::Bold, &clean_line(&answer.contract))];
    let opening = match answer.verdict {
        Some(Verdict::Depends) => "It depends. ",
        Some(Verdict::No) => "No. ",
        Some(Verdict::Yes) => "Yes. ",
        None => "",
    };
    let mut body = format_indented(wrap(&format!("{opening}{}", answer.text), width));

    if answer.verdict == Some(Verdict::No) {
        for source in answer
            .clauses
            .iter()
            .filter_map(|id| find_clause_source(report, &answer.contract, id))
        {
            body.extend(format_indented(wrap(&describe_changers(source), width)));
        }
    }

    let mut blocks = vec![title, body];

    if let Some(suggestion) = answer
        .suggestion
        .as_deref()
        .map(clean_line)
        .filter(|text| !text.is_empty())
    {
        let lead = match answer.verdict {
            Some(Verdict::Depends | Verdict::No) => "What would hold:",
            Some(Verdict::Yes) | None => "Suggestion:",
        };
        blocks.push(format_indented(wrap(
            &format!("{lead} {}", convert_first_lowercase(&suggestion)),
            width,
        )));
    }

    let evidence: Vec<String> = answer
        .evidence
        .iter()
        .map(|item| {
            format!(
                "{}:{}   {}",
                clean_line(&item.path),
                item.line,
                clean_source(&item.text).0.trim()
            )
        })
        .collect();
    blocks.push(render_rows(draw, "evidence", &evidence));
    blocks
}

/// The funnel of `tenet improve`: how far each piece got, and the budget.
pub(crate) fn draw_funnel(draw: &Draw<'_>, funnel: &Funnel, summary: &Summary) -> Vec<String> {
    let counts = [
        ("pieces visited", funnel.pieces_visited),
        ("clauses passed", funnel.clauses_passed),
        ("candidates", funnel.candidates),
        ("bugs confirmed", funnel.bugs_confirmed),
        ("fixes kept", funnel.fixes_kept),
    ];
    let digits = counts
        .iter()
        .map(|(_, number)| number.to_string().len())
        .max()
        .unwrap_or(1);
    let mut lines: Vec<String> = counts
        .iter()
        .map(|(name, number)| {
            format!(
                "  {}{number:>digits$}",
                draw.paint
                    .mark(Tone::Dim, &fill_to_width(name, FUNNEL_NAME))
            )
        })
        .collect();
    let spent = format_cost(summary.cost_usd);
    let budget = funnel.budget_usd.map_or_else(
        || spent.clone(),
        |limit| format!("{spent} of {}", format_cost(limit)),
    );
    lines.push(format!(
        "  {}{budget}",
        draw.paint
            .mark(Tone::Dim, &fill_to_width("spent", FUNNEL_NAME))
    ));
    lines
}

/// Each open question's card, in order.
pub(crate) fn draw_questions(draw: &Draw<'_>, questions: &[QuestionReport]) -> Vec<Vec<String>> {
    let total = questions.len();
    questions
        .iter()
        .enumerate()
        .flat_map(|(index, report)| draw_question(draw, report, index, total))
        .collect()
}

/// The card of the question at `index` of `total`: its place, where it is and who asked, the
/// question, and the keys.
pub(crate) fn draw_question(
    draw: &Draw<'_>,
    report: &QuestionReport,
    index: usize,
    total: usize,
) -> Vec<Vec<String>> {
    let question = &report.question;
    let width = draw.measure_text_width();
    let mut title = vec![format!("{} of {total}", index.saturating_add(1))];

    if let Some(path) = question.path.as_deref().map(clean_line) {
        title.push(
            question
                .line
                .map_or_else(|| path.clone(), |line| format!("{path}:{line}")),
        );
    }

    let asker = match question.asked_by {
        Role::Examiner => "the examiner".to_owned(),
        Role::Keeper => format!("the keeper of {}", clean_line(&report.contract)),
        Role::Lead => "the lead".to_owned(),
    };
    title.push(format!("asked by {asker}"));
    let mut text = format_indented(wrap(&question.text, width));
    text.extend(format_indented(
        question
            .detail
            .as_deref()
            .map(|detail| wrap(detail, width))
            .unwrap_or_default(),
    ));
    let mut keys: Vec<String> = question
        .options
        .iter()
        .map(|option| {
            format!(
                "  [{}] {}",
                clean_line(&option.key),
                clean_line(&option.label)
            )
        })
        .collect();
    keys.push("  [s] skip".to_owned());
    vec![
        vec![draw.paint.mark(Tone::Bold, &title.join("   "))],
        text,
        keys,
    ]
}

fn find_clause_source<'report>(
    report: &'report Report,
    contract: &str,
    id: &str,
) -> Option<&'report Source> {
    find_clause(report, contract, id).map(|clause| &clause.source)
}

pub(crate) fn find_clause<'report>(
    report: &'report Report,
    contract: &str,
    id: &str,
) -> Option<&'report crate::ClauseReport> {
    report
        .contracts
        .iter()
        .filter(|candidate| candidate.name == contract)
        .flat_map(|candidate| &candidate.clauses)
        .find(|clause| clause.id == id)
}

fn format_indented(lines: Vec<String>) -> Vec<String> {
    lines.into_iter().map(|line| format!("  {line}")).collect()
}

/// `text` with its first letter lower-cased, unless the word is an acronym.
fn convert_first_lowercase(text: &str) -> String {
    let mut characters = text.chars();

    match (characters.next(), characters.next()) {
        (Some(first), Some(second)) if second.is_lowercase() || second == ' ' => {
            format!(
                "{}{}",
                first.to_lowercase(),
                text.get(first.len_utf8()..).unwrap_or_default()
            )
        },
        (Some(_) | None, _) => text.to_owned(),
    }
}

/// Who may change a clause, by its source.
fn describe_changers(source: &Source) -> String {
    match source {
        Source::Derived { from } => {
            format!(
                "Tenet derived that clause from {}, so changing it needs approval in the pull \
                 request.",
                clean_line(from)
            )
        },
        Source::Observed {} => {
            "Tenet observed that clause in the code, so Tenet may rewrite it.".to_owned()
        },
        Source::Pack {} => {
            "That clause comes from a pack, so it changes only with the pack.".to_owned()
        },
        Source::Stated { by, on } => {
            let who = by.as_deref().map_or_else(
                || "A person".to_owned(),
                |name| convert_first_uppercase(&clean_line(name)),
            );
            let when = on
                .as_deref()
                .map(|date| format!(" on {}", clean_line(date)))
                .unwrap_or_default();
            format!("{who} stated that clause{when}, so only a person can change it.")
        },
    }
}

fn convert_first_uppercase(text: &str) -> String {
    let mut characters = text.chars();
    characters.next().map_or_else(String::new, |first| {
        format!("{}{}", first.to_uppercase(), characters.as_str())
    })
}
