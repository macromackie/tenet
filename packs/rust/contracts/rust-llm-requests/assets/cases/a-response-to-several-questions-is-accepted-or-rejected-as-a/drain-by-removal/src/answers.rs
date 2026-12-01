use std::collections::HashMap;

pub struct Question {
    pub id: u32,
    pub text: String,
}

pub fn accept(questions: &[Question], mut reply: HashMap<u32, String>) -> Result<Vec<(u32, String)>, String> {
    let mut accepted = Vec::with_capacity(questions.len());

    for question in questions {
        match reply.remove(&question.id) {
            Some(answer) => accepted.push((question.id, answer)),
            None => return Err(format!("no answer for {}", question.id)),
        }
    }

    if !reply.is_empty() {
        return Err(format!("{} answers to questions nobody asked", reply.len()));
    }

    Ok(accepted)
}
