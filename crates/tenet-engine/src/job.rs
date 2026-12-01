use tenet_contracts::Contract;
use tenet_worker::{
    DEFAULT_GRACE,
    Event,
    Payload,
    Request,
    RunningJob,
    Worker,
    WorkerError,
    find_node,
    install_bundle,
};

use crate::{
    Cancel,
    Sink,
    context::Context,
    failure::{build_worker_failure, from_problem},
    fold::Fold,
};

/// What the next step of a running job is.
enum Step {
    Cancelled,
    Ended,
    Event(Event),
    Failed(WorkerError),
}

/// Run one worker job and apply its events to disk as they arrive.
///
/// A job that is cancelled stops its worker, and the events the worker still writes while it
/// stops are applied too. A worker that cannot start or that breaks the protocol is a failure in
/// the fold.
pub(crate) async fn run_job(
    fold: &mut Fold<'_>,
    contracts: Vec<Contract>,
    payload: Payload,
    sink: &mut (dyn Sink + Send),
    cancel: &Cancel,
) {
    if cancel.is_cancelled() {
        fold.is_cancelled = true;

        return;
    }

    let context = fold.context;

    if let Err(problem) = context.project.state.prepare() {
        fold.fail(*from_problem(problem));

        return;
    }

    let worker = match start_worker(context).await {
        Ok(worker) => worker,
        Err(error) => {
            fold.fail(*build_worker_failure(&error));

            return;
        },
    };
    let request = Request {
        contracts,
        payload,
        root: context.read_root().to_path_buf(),
        settings: context.settings.clone(),
        state_directory: context.project.state.path.clone(),
    };
    let mut job = match worker.start(&request) {
        Ok(job) => job,
        Err(error) => {
            fold.fail(*build_worker_failure(&error));

            return;
        },
    };
    consume_events(fold, &mut job, sink, cancel).await;
}

/// Apply the events of a started job until it ends, fails or is cancelled.
#[expect(
    clippy::integer_division_remainder_used,
    reason = "`tokio::select!` picks a branch with `%`, and `biased` does not remove it."
)]
async fn consume_events(
    fold: &mut Fold<'_>,
    job: &mut RunningJob,
    sink: &mut (dyn Sink + Send),
    cancel: &Cancel,
) {
    loop {
        let step = tokio::select! {
            biased;
            () = cancel.wait_cancelled() => Step::Cancelled,
            next = job.read_next_event() => match next {
                Ok(Some(event)) => Step::Event(event),
                Ok(None) => Step::Ended,
                Err(error) => Step::Failed(error),
            },
        };

        match step {
            Step::Cancelled => {
                fold.is_cancelled = true;

                match job.cancel().await {
                    Ok(events) => events.into_iter().for_each(|event| fold.apply(event, sink)),
                    Err(error) => fold.fail(*build_worker_failure(&error)),
                }

                return;
            },
            Step::Ended => return,
            Step::Event(event) => {
                fold.apply(event, sink);

                if fold.is_broken {
                    return;
                }
            },
            Step::Failed(error) => {
                fold.fail(*build_worker_failure(&error));

                return;
            },
        }
    }
}

/// Stage the bundle in the user cache and find Node.
async fn start_worker(context: &Context) -> Result<Worker, WorkerError> {
    let host = &context.environment.host;
    let cache = host.find_cache_directory().ok_or(WorkerError::NoCache)?;
    let script = install_bundle(context.bundle, &cache)?;
    let node = find_node(host, context.read_root()).await?;
    Ok(Worker {
        grace: DEFAULT_GRACE,
        host: host.clone(),
        node,
        script,
    })
}
