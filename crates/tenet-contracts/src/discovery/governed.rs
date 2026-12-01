use crate::{Exemptions, Governs};

/// The project files a contract governs, relative to the root.
///
/// `pack_contract` is the contract's name when it came from a pack. Such a contract also leaves
/// out the paths that `tenet.toml` exempts from every pack contract or from that one.
#[inline]
#[must_use]
pub fn list_governed_files(
    scope: &str,
    governs: &Governs,
    exempt: &Exemptions,
    pack_contract: Option<&str>,
    files: &[String],
) -> Vec<String> {
    files
        .iter()
        .filter(|file| {
            pack_contract.map_or_else(
                || !exempt.is_exempt(file),
                |contract| !exempt.is_pack_contract_exempt(file, contract),
            )
        })
        .filter(|file| {
            let relative = if scope.is_empty() {
                Some(file.as_str())
            } else {
                file.strip_prefix(scope)
                    .and_then(|rest| rest.strip_prefix('/'))
            };
            relative.is_some_and(|path| governs.is_match(path))
        })
        .cloned()
        .collect()
}
