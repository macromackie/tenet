mod group;
mod output;

use alloc::sync::Arc;
use core::time::Duration;
use std::{
    io,
    path::PathBuf,
    process::{ExitStatus, Stdio},
    sync::Mutex,
};

use group::{kill_group, set_own_group};
use output::{Fault, MAX_LINE_BYTES, Tail, keep_tail, read_lines, write_request};
use tokio::{
    process::{Child, Command},
    sync::{mpsc, oneshot},
    task::JoinHandle,
    time::{Instant, timeout, timeout_at},
};

use crate::{Broken, Event, Host, Node, Request, WorkerError};

/// How long a worker may take to stop once its input closes, before it is killed.
pub const DEFAULT_GRACE: Duration = Duration::from_secs(DEFAULT_GRACE_SECONDS);

/// [`DEFAULT_GRACE`] in seconds.
const DEFAULT_GRACE_SECONDS: u64 = 5;

/// How long the end of standard error may take to arrive once the worker has ended.
const STDERR_WAIT: Duration = Duration::from_millis(STDERR_WAIT_MS);

/// [`STDERR_WAIT`] in milliseconds.
const STDERR_WAIT_MS: u64 = 500;

/// How many read lines may wait for the caller.
const LINE_QUEUE: usize = 64;

/// What the CLI needs to start workers: a Node, the staged bundle, and the host environment.
#[derive(Clone, Debug)]
pub struct Worker {
    pub grace: Duration,
    pub host: Host,
    pub node: Node,
    pub script: PathBuf,
}

impl Worker {
    /// The command that runs the worker for `request`, with a cleared environment.
    fn build_command(&self, request: &Request) -> Command {
        let mut command = Command::new(&self.node.path);
        let _configured = command
            .arg(&self.script)
            .env_clear()
            .envs(
                self.host
                    .build_worker_environment(&request.root, request.can_call_model()),
            )
            .current_dir(self.script.parent().unwrap_or(&self.script))
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .kill_on_drop(true);
        set_own_group(&mut command);
        command
    }

    /// Starts one worker process for `request` and writes the request line to it. Call it
    /// inside a Tokio runtime, then read the job's events with [`RunningJob::read_next_event`].
    #[inline]
    pub fn start(&self, request: &Request) -> Result<RunningJob, WorkerError> {
        let line = request.to_line().map_err(|error| {
            WorkerError::Request {
                job: request.payload.to_job().name(),
                problem: error.problem,
            }
        })?;
        let spawn_error = |source: io::Error| {
            WorkerError::Spawn {
                node: self.node.path.clone(),
                source,
            }
        };
        let mut child = self.build_command(request).spawn().map_err(spawn_error)?;
        let pid = child.id();
        let (Some(stdin), Some(stdout), Some(stderr)) =
            (child.stdin.take(), child.stdout.take(), child.stderr.take())
        else {
            return Err(spawn_error(io::Error::other("its pipes were not opened")));
        };
        let (sender, lines) = mpsc::channel(LINE_QUEUE);
        let (closer, close) = oneshot::channel();
        let tail = Arc::new(Mutex::new(Tail::default()));
        drop(tokio::spawn(read_lines(stdout, sender)));
        drop(tokio::spawn(write_request(stdin, line.into_bytes(), close)));
        Ok(RunningJob {
            child,
            closer: Some(closer),
            deadline: None,
            grace: self.grace,
            is_cancelled: false,
            is_done: false,
            is_finished: false,
            lines,
            number: 0,
            pid,
            script: self.script.clone(),
            stderr: Some(tokio::spawn(keep_tail(stderr, Arc::clone(&tail)))),
            tail,
        })
    }
}

/// One running worker process and the protocol state of its output.
#[derive(Debug)]
pub struct RunningJob {
    child: Child,
    closer: Option<oneshot::Sender<()>>,
    deadline: Option<Instant>,
    grace: Duration,
    is_cancelled: bool,
    is_done: bool,
    is_finished: bool,
    lines: mpsc::Receiver<Result<Vec<u8>, Fault>>,
    number: usize,
    pid: Option<u32>,
    script: PathBuf,
    stderr: Option<JoinHandle<()>>,
    tail: Arc<Mutex<Tail>>,
}

impl RunningJob {
    /// Checks one output line against the protocol and decodes it.
    async fn accept(&mut self, line: &[u8]) -> Result<Event, WorkerError> {
        self.number = self.number.saturating_add(1);
        let number = self.number;
        let event = match Event::from_bytes(line) {
            Ok(event) => event,
            Err(error) => {
                let problem = Broken::NotEvent {
                    line: number,
                    problem: error.problem,
                };

                return Err(self.fail(problem).await);
            },
        };
        let is_done = matches!(event, Event::Done(_));

        if self.is_done {
            let problem = if is_done {
                Broken::SecondDone { line: number }
            } else {
                Broken::AfterDone { line: number }
            };

            return Err(self.fail(problem).await);
        }

        self.is_done = is_done;
        Ok(event)
    }

    /// Asks the worker to stop by closing its standard input, and reads what it still writes.
    /// A worker that has not ended within the grace period is killed with every process it
    /// started. The events returned arrived while the worker stopped, so the caller can still
    /// apply what it finished.
    #[inline]
    pub async fn cancel(&mut self) -> Result<Vec<Event>, WorkerError> {
        self.is_cancelled = true;
        drop(self.closer.take());

        if self.deadline.is_none() {
            self.deadline = Instant::now().checked_add(self.grace);
        }

        let mut events = Vec::new();

        while let Some(event) = self.read_next_event().await? {
            events.push(event);
        }

        Ok(events)
    }

    /// Checks how the worker ended once its standard output has closed.
    async fn end(&mut self) -> Result<Option<Event>, WorkerError> {
        let deadline = self
            .deadline
            .or_else(|| Instant::now().checked_add(self.grace));
        let waited = match deadline {
            Some(at) => timeout_at(at, self.child.wait()).await.ok(),
            None => Some(self.child.wait().await),
        };
        let status = match waited {
            Some(Ok(status)) => status,
            Some(Err(source)) => {
                let line = self.number;

                return Err(self.fail(Broken::Read { line, source }).await);
            },
            None if self.is_cancelled => {
                self.kill().await;

                return Ok(None);
            },
            None => return Err(self.fail(Broken::KeptRunning).await),
        };
        self.is_finished = true;

        if !status.success() {
            return Err(self.report(Broken::Exit { status }).await);
        }

        if !self.is_done && !self.is_cancelled {
            return Err(self.report(Broken::NoDone { status }).await);
        }

        Ok(None)
    }

    /// Kills the worker for breaking the protocol and reports how it broke.
    async fn fail(&mut self, problem: Broken) -> WorkerError {
        self.kill().await;
        self.report(problem).await
    }

    /// Kills the worker and every process in its group, and reaps it.
    async fn kill(&mut self) {
        self.is_finished = true;
        drop(self.closer.take());
        kill_group(self.pid);
        let _killed: io::Result<()> = self.child.start_kill();
        let _reaped: io::Result<ExitStatus> = self.child.wait().await;
    }

    /// Reads the next event as it arrives, in the order the worker wrote it. It returns `None`
    /// once the worker has ended as the protocol requires: exactly one `done` event, nothing
    /// after it, and exit status 0. After [`RunningJob::cancel`], a worker may end without `done`.
    /// Dropping the returned future while it waits for a line loses nothing.
    #[inline]
    pub async fn read_next_event(&mut self) -> Result<Option<Event>, WorkerError> {
        if self.is_finished {
            return Ok(None);
        }

        let received = match self.deadline {
            Some(at) => timeout_at(at, self.lines.recv()).await.ok(),
            None => Some(self.lines.recv().await),
        };

        match received {
            None => {
                self.kill().await;
                Ok(None)
            },
            Some(Some(Ok(line))) => self.accept(&line).await.map(Some),
            Some(Some(Err(Fault::TooLong))) => {
                let line = self.number.saturating_add(1);
                let limit_bytes = MAX_LINE_BYTES;
                Err(self.fail(Broken::TooLong { limit_bytes, line }).await)
            },
            Some(Some(Err(Fault::Read(source)))) => {
                let line = self.number;
                Err(self.fail(Broken::Read { line, source }).await)
            },
            Some(None) => self.end().await,
        }
    }

    /// The error for `problem`, with the last lines of the worker's standard error.
    async fn report(&mut self, problem: Broken) -> WorkerError {
        if let Some(mut reader) = self.stderr.take()
            && timeout(STDERR_WAIT, &mut reader).await.is_err()
        {
            reader.abort();
        }

        let stderr = match self.tail.lock() {
            Ok(guard) => guard.render(),
            Err(poisoned) => poisoned.into_inner().render(),
        };
        WorkerError::Broken {
            problem,
            script: self.script.clone(),
            stderr,
        }
    }
}

impl Drop for RunningJob {
    #[inline]
    fn drop(&mut self) {
        if !self.is_finished {
            kill_group(self.pid);
        }
    }
}
