#!/usr/bin/env bash
set -euo pipefail

if [[ $# -ne 3 ]]; then
  printf 'usage: %s <target> <version> <artifact-dir>\n' "$0" >&2
  exit 2
fi

target="$1"
version="$2"
artifact_dir="$3"

archive="${artifact_dir}/tenet-${target}.tar.xz"
expected=$(awk '{print $1}' "${archive}.sha256")
actual=$(shasum -a 256 "${archive}" | awk '{print $1}')
test "${actual}" = "${expected}"

work=$(mktemp -d)
trap 'rm -rf -- "${work}"' EXIT

mkdir -p "${work}/unpacked"
tar -xJf "${archive}" -C "${work}/unpacked"
binary="${work}/unpacked/tenet-${target}/tenet"

binary_info=$(file "${binary}")
case "${target}" in
  aarch64-apple-darwin)
    [[ "${binary_info}" == *"Mach-O 64-bit executable arm64"* ]]
    ;;
  x86_64-apple-darwin)
    [[ "${binary_info}" == *"Mach-O 64-bit executable x86_64"* ]]
    ;;
  aarch64-unknown-linux-gnu)
    [[ "${binary_info}" == *"ELF 64-bit"* && "${binary_info}" == *"ARM aarch64"* ]]
    ;;
  x86_64-unknown-linux-gnu)
    [[ "${binary_info}" == *"ELF 64-bit"* && "${binary_info}" == *"x86-64"* ]]
    ;;
  *)
    printf 'unsupported smoke target: %s\n' "${target}" >&2
    exit 1
    ;;
esac

reported=$("${binary}" --version)
test "${reported}" = "tenet ${version}"
"${binary}" --help

mkdir -p "${work}/fixture/.contracts/errors"
printf '%s\n' \
  '---' \
  'name: errors' \
  'description: Failures are preserved.' \
  'governs:' \
  '  - "**/*.rs"' \
  '---' \
  '' \
  '# Errors' \
  '' \
  '## A failure is never discarded.' \
  '' \
  'Stated by smoke on 2026-01-01.' > "${work}/fixture/.contracts/errors/CONTRACT.md"
printf 'fn main() {}\n' > "${work}/fixture/sample.rs"

(
  cd "${work}/fixture"
  "${binary}" --json > "${work}/home.json"
  jq -e '.schema == "tenet.report/1" and .command == "home"' "${work}/home.json"
  # The clause has no exam yet, so the check reports it unverified and exits 2 without a model request.
  code=0
  "${binary}" check --all --json > "${work}/check.json" || code=${?}
  test "${code}" = 2
  jq -e '.contracts[0].clauses[0] | .id == "a-failure-is-never-discarded" and .state == "unverified" and .reason == "not_examined"' "${work}/check.json"
)

# Verify that a node check script runs through the compiled binary via BUN_BE_BUN=1 with no node on PATH.
no_node_path=""
IFS=: read -r -a path_dirs <<< "/usr/bin:/bin"
for dir in "${path_dirs[@]}"; do
  if [[ -x "${dir}/node" ]]; then
    continue
  fi
  no_node_path="${no_node_path:+${no_node_path}:}${dir}"
done

if PATH="${no_node_path}" command -v node > /dev/null 2>&1; then
  printf 'node unexpectedly remained on PATH: %s\n' "${no_node_path}" >&2
  exit 1
fi

mkdir -p "${work}/scripted/.contracts/style/assets/checks" "${work}/scripted/.contracts/style/assets/cases"
printf '%s\n' \
  '---' \
  'name: style' \
  'description: Source files stay clean.' \
  'governs:' \
  '  - "**/*.rs"' \
  '---' \
  '' \
  '# Style' \
  '' \
  '## Source files contain no TODO markers.' \
  '' \
  'Stated by smoke on 2026-01-01.' > "${work}/scripted/.contracts/style/CONTRACT.md"

cat > "${work}/scripted/.contracts/style/assets/checks/no-todo.mjs" <<'EOF'
import { readFileSync } from 'node:fs';
const source = readFileSync('sample.rs', 'utf8');
if (source.includes('TODO')) {
  console.log('TENET_FINDING: ' + JSON.stringify({ label: 'found TODO marker', line: 1, path: 'sample.rs' }));
  process.exit(1);
}
EOF

printf '%s\n' \
  '{"schema":"tenet.cases/1","clause":"source-files-contain-no-todo-markers","cases":[{"name":"todo-marker","kind":"bug","expected":"violated","why":"A TODO marker violates the clause."}]}' \
  > "${work}/scripted/.contracts/style/assets/cases/source-files-contain-no-todo-markers.json"

cat > "${work}/scripted/.contracts/style/assets/receipt.json" <<'EOF'
{
  "schema": "tenet.receipt/1",
  "contract": "style",
  "clauses": {
    "source-files-contain-no-todo-markers": {
      "sentence": "blake3:a53a454bdd9f80971929e5421823ff43698f512bd49d982e61c401492ab89723",
      "checks": [
        {
          "run": ["node", "{assets}/checks/no-todo.mjs"],
          "files": {
            "checks/no-todo.mjs": "blake3:17f1be0e791b3ee91aacf368cd3a8d6aad584cd7e3137d84910ae9ff773c46ef"
          }
        }
      ],
      "settled_by": "script",
      "exam": {
        "passed": true,
        "examiner": "smoke/examiner",
        "keeper": "smoke/keeper",
        "cases": "blake3:2744aeeb456d2b5c7b0799eb20bf05af4b2b84e72808264f67d7a6b1e61ba3ab",
        "results": [
          {
            "case": "todo-marker",
            "expected": "violated",
            "got": ["violated"],
            "by": "script"
          }
        ]
      }
    }
  }
}
EOF

(
  cd "${work}/scripted"
  printf 'fn main() {}\n' > sample.rs
  PATH="${no_node_path}" "${binary}" check --all --json > "${work}/holds.json"
  jq -e '.contracts[0].clauses[0] | .id == "source-files-contain-no-todo-markers" and .state == "holds" and .by == "script"' "${work}/holds.json"
  printf 'fn main() { /* TODO */ }\n' > sample.rs
  code=0
  PATH="${no_node_path}" "${binary}" check --all --json > "${work}/violated.json" || code=${?}
  test "${code}" = 1
  jq -e '.contracts[0].clauses[0] | .id == "source-files-contain-no-todo-markers" and .state == "violated" and .by == "script" and .findings[0].path == "sample.rs" and .findings[0].label == "found TODO marker"' "${work}/violated.json"
)
