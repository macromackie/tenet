#!/usr/bin/env bash
set -euo pipefail

shasum -a 256 --check .checks/package-boundaries/SHA256SUMS
shasum -a 256 --check .checks/npm/SHA256SUMS
if ! cmp -s .checks/npm/package-lock.json .checks/npm/node_modules/.package-lock.json; then
  npm --prefix .checks/npm ci --ignore-scripts --no-fund --no-audit
fi
bun install --frozen-lockfile --ignore-scripts
exec uv run --locked --script .checks/package-boundaries/check-package-boundaries.py \
  --root . --config package-boundaries.json
