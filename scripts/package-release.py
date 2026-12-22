import argparse
import filecmp
import gzip
import hashlib
import json
import re
import sys
import tarfile
import tomllib
from pathlib import Path

TARGETS = ("darwin-arm64", "darwin-x64", "linux-arm64", "linux-x64")
PACKS = {"universal@1", "universal@2", "universal@3", "typescript@1", "typescript@2", "python@1", "rust@1"}
COMMON = ("version", "commit", "inputs", "packs", "build", "bun", "typescript", "parser", "runtimeAssets")

with Path(__file__).resolve().parents[1].joinpath("mise.toml").open("rb") as config:
    tools = tomllib.load(config)["tools"]


def require(condition, message):
    if not condition:
        raise SystemExit(message)


def sha256(stream):
    digest = hashlib.sha256()
    for block in iter(lambda: stream.read(1024 * 1024), b""):
        digest.update(block)
    return digest.hexdigest()


def provenance(data, target):
    require(data["target"] == target, f"Wrong target for {target}")
    require(re.fullmatch(r"[0-9]+\.[0-9]+\.[0-9]+", data["version"]), "Invalid version")
    require(re.fullmatch(r"[0-9a-f]{40}", data["commit"]), "Invalid commit")
    require(re.fullmatch(r"[0-9a-f]{64}", data["inputs"]["bun.lock"]), "Invalid lock hash")
    require(data.get("bun") == tools["bun"], f"Build requires Bun {tools['bun']}")
    build = data.get("build")
    require(isinstance(build, dict), "Missing build settings")
    require(build.get("aot") is True, "AOT build required")
    require(build.get("bytecode") is False, "Unexpected bytecode build")
    require(build.get("functionSource") is False, "Function source retained")
    require(build.get("sourcemap") == "external", "External source map required")
    require(build.get("trim") == {"locales": ["en"]}, "Unexpected trim settings")
    require(build.get("disallowCodeGenerationFromStrings") == "strict",
            "Strict code generation policy required")
    require(build.get("aotAllowCodeFromDisk") is False, "Disk code loading enabled")
    assets = data["runtimeAssets"]
    for key in ("durable", "codemode", "telemetry", "quickjs"):
        require(re.fullmatch(r"[0-9]+\.[0-9]+\.[0-9]+", assets[key]), f"Invalid {key} version")
    require(assets["durable"] == assets["codemode"] == assets["telemetry"], "Pi versions differ")
    for key in ("worker", "implementation", "wasm"):
        require(re.fullmatch(r"[0-9a-f]{64}", assets[key]), f"Invalid {key} hash")
    packs = sorted(data["packs"], key=lambda item: item["id"])
    require([p["id"] for p in packs] == sorted(PACKS), "Missing or duplicate packs")
    for pack in packs:
        require(re.fullmatch(r"b3:[0-9a-f]{64}", pack["digest"]), "Invalid pack digest")
    keys = COMMON + ("target", "dirty", "binary")
    record = {key: data[key] for key in keys}
    record["packs"] = packs
    return record


def qualification(data):
    require(not data.get("buildOnly"), "A build-only record cannot qualify a release")
    for test in ("bootstrap", "distribution", "codemode"):
        require(data["results"][test] == "passed", f"Failed {test} for {data['target']}")
    runtime = data["runtime"]
    stats = runtime["diagnostics"]
    require(runtime["delivered"] == "host:embedded" and runtime["scripted"] == 2 and
            runtime["active"] == runtime["paid"] == stats["reports"] == 0 and
            stats["phaseCount"] > 0 and stats["peakTasks"] > 0 and stats["partial"] is False,
            "Incomplete offline runtime proof")

    return {"isolation": data["isolation"], "results": data["results"], "runtime": runtime}


def checksum(archive, digest):
    return f"{digest}  {archive.name}\n"


def verify_archive(archive, record):
    with archive.open("rb") as stream:
        require(stream.read(8) == bytes.fromhex("1f8b080000000000"), f"Bad gzip header in {archive}")
        stream.seek(0)
        digest = sha256(stream)
    require(digest == record["archive"]["sha256"], f"Bad digest for {archive}")
    line = checksum(archive, digest)
    require(Path(f"{archive}.sha256").read_text() == line, f"Bad checksum file for {archive}")
    with tarfile.open(archive, "r:gz") as tar:
        item = tar.next()
        require(item and item.name == "tenet" and item.isreg(), f"Invalid entry in {archive}")
        require((item.mode, item.uid, item.gid, item.mtime) == (0o755, 0, 0, 0),
                f"Noncanonical metadata in {archive}")
        with tar.extractfile(item) as executable:
            binary = {"sha256": sha256(executable), "bytes": item.size}
        require(binary == record["binary"] and tar.next() is None, f"Bad contents in {archive}")
    return line


def package(target, binary, metadata, out, compare):
    data = json.loads(metadata.read_bytes())
    record = provenance(data, target)
    with binary.open("rb") as stream:
        actual = {"sha256": sha256(stream), "bytes": binary.stat().st_size}
    require(actual == record["binary"], "Binary differs from its build record")
    out.mkdir(parents=True, exist_ok=True)
    archive = out / f"tenet-{target}.tar.gz"
    if compare:
        previous = compare / archive.name
        require(not out.samefile(compare), "Comparison needs separate directories")
        first = json.loads((compare / f"tenet-{target}.release.json").read_bytes())
        require(provenance(first, target) == record, "Rebuild inputs or executable differ")
        verify_archive(previous, first)
        if data.get("buildOnly"):
            data = first
        elif not first.get("buildOnly"):
            qualified = qualification(first)
            require(qualified["isolation"] == data["isolation"], "Different isolation settings")
    if not compare and data.get("buildOnly") is True:
        record["buildOnly"] = True
    else:
        record.update(qualification(data))
    item = tarfile.TarInfo("tenet")
    item.size = actual["bytes"]
    item.mode = 0o755
    item.mtime = item.uid = item.gid = 0
    with (
        binary.open("rb") as stream,
        archive.open("wb") as raw,
        gzip.GzipFile(filename="", mode="wb", fileobj=raw, mtime=0, compresslevel=6) as gz,
        tarfile.open(fileobj=gz, mode="w|", format=tarfile.USTAR_FORMAT) as tar,
    ):
        tar.addfile(item, stream)
    with archive.open("rb") as stream:
        digest = sha256(stream)
    Path(f"{archive}.sha256").write_text(checksum(archive, digest))
    record["archive"] = {"sha256": digest}
    verify_archive(archive, record)
    record["reproducible"] = False
    if compare:
        require(not previous.samefile(archive) and filecmp.cmp(previous, archive, shallow=False),
                "Rebuilt archive differs")
        record["reproducible"] = True
    (out / f"tenet-{target}.release.json").write_text(json.dumps(record, indent=2) + "\n")


def aggregate(directory):
    require(all(p.is_file() and not p.is_symlink() for p in directory.iterdir()),
            "Release assets must be regular files")
    expected = {f"tenet-{t}.{ext}" for t in TARGETS for ext in ("release.json", "tar.gz", "tar.gz.sha256")}
    actual = {p.name for p in directory.iterdir()} - {"SHA256SUMS", "release-manifest.json"}
    require(actual == expected, f"Unexpected release inventory: {sorted(actual ^ expected)}")
    records = []
    sums = []
    common = None
    for target in TARGETS:
        path = directory / f"tenet-{target}.release.json"
        data = json.loads(path.read_bytes())
        record = provenance(data, target)
        record.update(qualification(data))
        require(data["reproducible"] is True, f"Unverified rebuild for {target}")
        require(record["dirty"] is False and record["isolation"]["smoke"] == "os",
                f"Unqualified checkout or isolation for {target}")
        record.update(archive=data["archive"], reproducible=True)
        sums.append(verify_archive(directory / f"tenet-{target}.tar.gz", record))
        shared = {key: record.pop(key) for key in COMMON}
        require(common is None or common == shared, f"Different release inputs for {target}")
        common = shared
        records.append(record)
    (directory / "SHA256SUMS").write_text("".join(sums))
    manifest = {**common, "targets": records}
    (directory / "release-manifest.json").write_text(json.dumps(manifest, indent=2) + "\n")


require(sys.version.split()[0] == tools["python"], f"Packaging requires Python {tools['python']}")

cli = argparse.ArgumentParser(prog="package-release")
cli.add_argument("--aggregate", type=Path, metavar="DIR")
cli.add_argument("--compare", type=Path, metavar="FIRST_PACKAGE_DIR")
cli.add_argument("target", nargs="?", choices=TARGETS)
for name in ("binary", "metadata", "out"):
    cli.add_argument(name, type=Path, nargs="?")
args = cli.parse_args()
if args.aggregate and not (args.target or args.compare):
    aggregate(args.aggregate)
elif args.out and not args.aggregate:
    package(args.target, args.binary, args.metadata, args.out, args.compare)
else:
    cli.error("expected TARGET BINARY METADATA OUT [--compare DIR] or --aggregate DIR")
