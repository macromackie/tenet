use alloc::collections::BTreeMap;
use std::{fs, path::Path};

use tenet_report::{Report, SourceLines};

/// The largest file read for a snippet, in bytes.
const SOURCE_BYTES: u64 = 0x0010_0000;

/// The texts of the files a report points at, for its renderers to draw snippets from.
#[derive(Clone, Debug, Default)]
pub struct Sources {
    files: BTreeMap<String, String>,
}

impl Sources {
    /// Read every file a finding or a document failure of `report` names, relative to `root`.
    /// A file that is missing, too large or not text is left out, so its finding is drawn
    /// without a snippet.
    pub(crate) fn read(root: &Path, report: &Report) -> Self {
        let findings = report
            .contracts
            .iter()
            .flat_map(|contract| &contract.clauses)
            .flat_map(|clause| &clause.findings)
            .map(|found| found.finding.path.as_str());
        let document = report
            .failure
            .iter()
            .filter_map(|failure| failure.document.as_ref())
            .map(|problem| problem.path.as_str());
        let mut files = BTreeMap::new();

        for path in findings.chain(document) {
            let safe = !path.starts_with('/') && path.split('/').all(|part| part != "..");

            if !safe || files.contains_key(path) {
                continue;
            }

            let disk = root.join(path);
            let small = fs::metadata(&disk).is_ok_and(|found| found.len() <= SOURCE_BYTES);

            if let Some(text) = small.then(|| fs::read_to_string(&disk).ok()).flatten() {
                drop(files.insert(path.to_owned(), text));
            }
        }

        Self { files }
    }
}

impl SourceLines for Sources {
    #[inline]
    fn read_line(&self, path: &str, line: usize) -> Option<String> {
        self.files.read_line(path, line)
    }
}
