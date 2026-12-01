use std::collections::{BTreeMap, BTreeSet};

pub struct Question {
    pub id: String,
    pub text: String,
}

pub fn accept(questions: &[Question], reply: BTreeMap<String, String>) -> Result<BTreeMap<String, String>, String> {
    let asked: BTreeSet<&String> = questions.iter().map(|question| &question.id).collect();
    let got: BTreeSet<&String> = reply.keys().collect();

    if !asked.is_subset(&got) {
        return Err(String::from("reply misses a question"));
    }

    Ok(reply)
}
