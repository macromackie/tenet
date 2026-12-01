use std::collections::BTreeMap;

pub struct Question {
    pub id: String,
    pub text: String,
}

pub fn accept(questions: &[Question], reply: &BTreeMap<String, String>) -> Vec<(String, String)> {
    questions
        .iter()
        .filter_map(|question| reply.get(&question.id).map(|answer| (question.id.clone(), answer.clone())))
        .collect()
}
