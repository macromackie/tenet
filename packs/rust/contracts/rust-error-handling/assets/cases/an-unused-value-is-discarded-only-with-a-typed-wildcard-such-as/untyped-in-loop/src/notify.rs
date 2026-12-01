//! Notify listeners of new entries.

use std::sync::mpsc::Sender;

/// Send an account name to every listener.
pub fn notify(listeners: &[Sender<String>], account: &str) {
    for listener in listeners {
        let _ = listener.send(account.to_owned());
    }
}
