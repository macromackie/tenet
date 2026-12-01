use tenet_worker::{Cost, Progress};

/// What a command reports while it runs, for the binary to draw on standard error.
#[derive(Clone, Debug, PartialEq)]
pub enum Update {
    /// One model call and what it cost.
    Cost(Cost),
    /// A line of progress from the worker.
    Progress(Progress),
}

/// Where a command sends its updates. Any `FnMut(Update)` closure is a sink.
pub trait Sink {
    /// Take one update.
    fn update(&mut self, update: Update);
}

impl<Function> Sink for Function
where
    Function: FnMut(Update),
{
    #[inline]
    fn update(&mut self, update: Update) {
        self(update);
    }
}
