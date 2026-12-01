/// One file of a pack, as the build embeds it.
#[derive(Clone, Debug, Eq, PartialEq)]
pub struct PackFile {
    /// The file's bytes.
    pub bytes: Vec<u8>,
    /// The file's path under the packs folder, such as `typescript/pack.toml`.
    pub path: String,
}
