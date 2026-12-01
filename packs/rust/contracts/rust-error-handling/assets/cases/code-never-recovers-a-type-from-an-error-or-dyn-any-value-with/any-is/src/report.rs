//! Report why a line failed.

use std::any::Any;

/// The message of a panic payload.
pub fn panic_message(payload: &(dyn Any + Send)) -> String {
    if payload.is::<String>() {
        return <dyn Any>::downcast_ref::<String>(payload).cloned().unwrap_or_default();
    }

    String::from("unknown panic")
}
