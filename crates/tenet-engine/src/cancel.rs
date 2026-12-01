use alloc::sync::Arc;

use tokio::sync::watch;

/// A handle that cancels a running command. Clones share one state, so the binary keeps one
/// clone for its signal handler and passes another to the command.
///
/// A cancelled command stops its worker, keeps what was finished, and says so in its report.
#[derive(Clone, Debug)]
pub struct Cancel {
    sender: Arc<watch::Sender<bool>>,
}

impl Cancel {
    /// Cancel every command that holds this handle. Cancelling twice changes nothing.
    #[inline]
    pub fn cancel(&self) {
        let _was: bool = self.sender.send_replace(true);
    }

    /// Tell whether the handle was cancelled.
    #[inline]
    #[must_use]
    pub fn is_cancelled(&self) -> bool {
        *self.sender.borrow()
    }

    /// A handle that is not cancelled yet.
    #[inline]
    #[must_use]
    pub fn new() -> Self {
        let (sender, _receiver) = watch::channel(false);
        Self {
            sender: Arc::new(sender),
        }
    }

    /// Wait until the handle is cancelled.
    pub(crate) async fn wait_cancelled(&self) {
        let mut receiver = self.sender.subscribe();
        drop(receiver.wait_for(|cancelled| *cancelled).await);
    }
}

impl Default for Cancel {
    #[inline]
    fn default() -> Self {
        Self::new()
    }
}
