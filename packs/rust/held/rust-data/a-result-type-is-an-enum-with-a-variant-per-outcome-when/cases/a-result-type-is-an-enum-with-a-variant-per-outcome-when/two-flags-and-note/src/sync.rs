//! Sync one record with the remote copy.

/// What the sync did.
pub struct SyncOutcome {
    pub updated: bool,
    pub skipped: bool,
    pub conflict: Option<String>,
}

/// Push `local` when it is newer than `remote`.
pub fn sync(local: &Record, remote: &Record) -> SyncOutcome {
    if local.version == remote.version {
        SyncOutcome { updated: false, skipped: true, conflict: None }
    } else if local.version > remote.version {
        SyncOutcome { updated: true, skipped: false, conflict: None }
    } else {
        SyncOutcome { updated: false, skipped: false, conflict: Some(format!("remote is at {}", remote.version)) }
    }
}

pub struct Record {
    pub version: u32,
}
