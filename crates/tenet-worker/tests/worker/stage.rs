//! The worker bundle is staged once per content hash in the user cache.

use std::{
    fs,
    os::unix::fs::MetadataExt as _,
    path::{Path, PathBuf},
    thread,
};

use tenet_worker::{Host, install_bundle};

/// The user cache under `HOME = /home/me` on macOS.
#[cfg(target_os = "macos")]
const HOME_CACHE: &str = "/home/me/Library/Caches";

/// The user cache under `HOME = /home/me` elsewhere.
#[cfg(not(target_os = "macos"))]
const HOME_CACHE: &str = "/home/me/.cache";

/// Where the spec puts a staged bundle.
fn find_expected_path(cache: &Path, bundle: &[u8]) -> PathBuf {
    cache
        .join("tenet/worker")
        .join(blake3::hash(bundle).to_hex().as_str())
        .join("worker.mjs")
}

/// Covers `worker-protocol: the-embedded-worker-bundle-is-staged-once-per-content-hash`.
///
/// The bundle is written at `<cache>/tenet/worker/<blake3>/worker.mjs`, and a second stage reuses
/// the file.
#[test]
fn the_bundle_is_staged_once_at_its_hash() {
    let cache = tempfile::tempdir().unwrap();
    let bundle = b"export const worker = 1;\n";
    let staged = install_bundle(bundle, cache.path()).unwrap();
    assert_eq!(staged, find_expected_path(cache.path(), bundle));
    assert_eq!(fs::read(&staged).unwrap(), bundle);
    let first = fs::metadata(&staged).unwrap().ino();
    assert_eq!(install_bundle(bundle, cache.path()).unwrap(), staged);
    assert_eq!(
        fs::metadata(&staged).unwrap().ino(),
        first,
        "the file was reused"
    );
    let other = install_bundle(b"export const worker = 2;\n", cache.path()).unwrap();
    assert_ne!(other, staged, "another bundle has another folder");
}

/// Covers `worker-protocol: the-embedded-worker-bundle-is-staged-once-per-content-hash`.
///
/// A staged file that does not hold the bundle is replaced.
#[test]
fn a_damaged_staged_file_is_replaced() {
    let cache = tempfile::tempdir().unwrap();
    let bundle = b"export const worker = 3;\n";
    let staged = install_bundle(bundle, cache.path()).unwrap();
    fs::write(&staged, b"export const wor").unwrap();
    assert_eq!(install_bundle(bundle, cache.path()).unwrap(), staged);
    assert_eq!(fs::read(&staged).unwrap(), bundle);
}

/// Covers `worker-protocol: the-embedded-worker-bundle-is-staged-once-per-content-hash`.
///
/// Many stagers at once all succeed, and the file holds the whole bundle with nothing left over.
#[test]
fn concurrent_stagers_leave_one_whole_file() {
    let cache = tempfile::tempdir().unwrap();
    let bundle = vec![b'x'; 0x0010_0000];
    let paths: Vec<PathBuf> = thread::scope(|scope| {
        let mut handles = Vec::new();

        for _ in 0_u8..8_u8 {
            handles.push(scope.spawn(|| install_bundle(&bundle, cache.path()).unwrap()));
        }

        handles
            .into_iter()
            .map(|handle| handle.join().unwrap())
            .collect()
    });
    let expected = find_expected_path(cache.path(), &bundle);
    assert!(paths.iter().all(|path| *path == expected), "{paths:?}");
    assert_eq!(fs::read(&expected).unwrap(), bundle);
    let left: Vec<_> = fs::read_dir(expected.parent().unwrap()).unwrap().collect();
    assert_eq!(left.len(), 1, "no temporary file is left: {left:?}");
}

/// Covers `worker-protocol: the-embedded-worker-bundle-is-staged-once-per-content-hash`.
///
/// The user cache is `XDG_CACHE_HOME`, or else the cache folder under `HOME`.
#[test]
fn the_user_cache_comes_from_the_host() {
    let xdg = Host::from_vars([("XDG_CACHE_HOME", "/caches"), ("HOME", "/home/me")]);
    assert_eq!(xdg.find_cache_directory(), Some(PathBuf::from("/caches")));
    let relative = Host::from_vars([("XDG_CACHE_HOME", "caches"), ("HOME", "/home/me")]);
    assert_eq!(
        relative.find_cache_directory(),
        Some(PathBuf::from(HOME_CACHE))
    );
    assert_eq!(
        Host::from_vars(Vec::<(String, String)>::new()).find_cache_directory(),
        None
    );
}
