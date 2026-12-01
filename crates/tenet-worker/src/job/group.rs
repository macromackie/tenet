use tokio::process::Command;

/// Starts the worker in a process group of its own, so a kill reaches every process it started
/// and a terminal's interrupt reaches only the CLI.
#[cfg(unix)]
pub(crate) fn set_own_group(command: &mut Command) {
    let _grouped = command.process_group(0);
}

/// Process groups exist only on Unix.
#[cfg(not(unix))]
pub(crate) const fn set_own_group(_command: &mut Command) {}

/// Kills every process in the group the worker leads. Call it only before the worker is reaped,
/// so the group id cannot belong to another process yet.
#[cfg(unix)]
pub(crate) fn kill_group(pid: Option<u32>) {
    use rustix::{
        io::Errno,
        process::{Pid, Signal, kill_process_group},
    };
    let leader = pid
        .and_then(|id| i32::try_from(id).ok())
        .and_then(Pid::from_raw);

    if let Some(group) = leader {
        let _gone: Result<(), Errno> = kill_process_group(group, Signal::KILL);
    }
}

/// Process groups exist only on Unix.
#[cfg(not(unix))]
pub(crate) const fn kill_group(_pid: Option<u32>) {}
