use alloc::sync::Arc;
use std::{io, sync::Mutex};

use tokio::{
    io::{AsyncBufReadExt as _, AsyncReadExt as _, AsyncWriteExt as _, BufReader},
    process::{ChildStderr, ChildStdin, ChildStdout},
    sync::{mpsc, oneshot},
};

/// The bytes of standard error read at a time.
const READ_BYTES: usize = 4_096;

/// The longest event line a worker may write.
pub(crate) const MAX_LINE_BYTES: u64 = 0x0100_0000;

/// How many bytes of standard error are kept.
const TAIL_BYTES: usize = 0x4000;

/// How many lines of standard error an error report shows.
const TAIL_LINES: usize = 20;

/// Why the output of a worker could not be read.
#[derive(Debug)]
pub(crate) enum Fault {
    Read(io::Error),
    TooLong,
}

/// The end of a worker's standard error.
#[derive(Debug, Default)]
pub(crate) struct Tail {
    bytes: Vec<u8>,
}

impl Tail {
    /// Adds `chunk` and forgets the oldest bytes beyond the limit.
    fn push(&mut self, chunk: &[u8]) {
        self.bytes.extend_from_slice(chunk);
        let excess = self.bytes.len().saturating_sub(TAIL_BYTES);
        drop(self.bytes.drain(..excess));
    }

    /// The last lines, with control characters other than tabs left out.
    pub(crate) fn render(&self) -> String {
        let text = String::from_utf8_lossy(&self.bytes);
        let mut lines: Vec<String> = text
            .lines()
            .rev()
            .take(TAIL_LINES)
            .map(|line| {
                line.chars()
                    .filter(|character| *character == '\t' || !character.is_control())
                    .collect()
            })
            .collect();
        lines.reverse();
        lines.join("\n").trim().to_owned()
    }
}

/// Sends each line of `stdout`, without its newline, until the stream ends or a line cannot be
/// read.
pub(crate) async fn read_lines(stdout: ChildStdout, lines: mpsc::Sender<Result<Vec<u8>, Fault>>) {
    let mut reader = BufReader::new(stdout);

    loop {
        let mut line = Vec::new();
        let mut limited = (&mut reader).take(MAX_LINE_BYTES.saturating_add(1));
        let read = limited.read_until(b'\n', &mut line).await;
        let sent = match read {
            Ok(0) => return,
            Ok(_) => lines.send(finish_line(line)).await,
            Err(error) => lines.send(Err(Fault::Read(error))).await,
        };

        if sent.is_err() {
            return;
        }
    }
}

/// A read line without its newline, or [`Fault::TooLong`] when it has no end within the limit.
fn finish_line(mut line: Vec<u8>) -> Result<Vec<u8>, Fault> {
    if line.last() == Some(&b'\n') {
        let _newline: Option<u8> = line.pop();

        return Ok(line);
    }

    let length = u64::try_from(line.len()).unwrap_or(u64::MAX);

    if length > MAX_LINE_BYTES {
        Err(Fault::TooLong)
    } else {
        Ok(line)
    }
}

/// Keeps the end of `stderr` in `tail` until the stream ends.
pub(crate) async fn keep_tail(mut stderr: ChildStderr, tail: Arc<Mutex<Tail>>) {
    let mut buffer = vec![0_u8; READ_BYTES];

    loop {
        let count = match stderr.read(&mut buffer).await {
            Ok(0) | Err(_) => return,
            Ok(count) => count,
        };
        let chunk = buffer.get(..count).unwrap_or_default();

        match tail.lock() {
            Ok(mut guard) => guard.push(chunk),
            Err(poisoned) => poisoned.into_inner().push(chunk),
        }
    }
}

/// Writes the request line, then keeps standard input open until `close` fires or is dropped.
pub(crate) async fn write_request(
    mut stdin: ChildStdin,
    line: Vec<u8>,
    close: oneshot::Receiver<()>,
) {
    let written = stdin.write_all(&line).await.and(stdin.flush().await);

    if written.is_ok() {
        let _closed: Result<(), oneshot::error::RecvError> = close.await;
    }

    drop(stdin);
}
