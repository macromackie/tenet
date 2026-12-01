#!/usr/bin/env bash
# Builds worker.bundle, the one-file worker the tenet binary embeds, with the licenses of every bundled package.
# With --check, fails when the committed bundle differs from a fresh build.
set -euo pipefail
cd -- "$(dirname -- "$0")"
scratch="$(mktemp -d)"
trap 'rm -rf -- "${scratch}"' EXIT
node_modules/.bin/esbuild worker.mts --bundle --format=esm --platform=node --target=node22 \
  --charset=utf8 --legal-comments=eof --outfile="${scratch}/worker.mjs" \
  --metafile="${scratch}/inputs.json" --log-level=warning

node --input-type=module - "${scratch}/inputs.json" >> "${scratch}/worker.mjs" <<'JS'
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';

const metadata = JSON.parse(readFileSync(process.argv[2], 'utf8'));
const packages = new Set();
for (const file of Object.keys(metadata.inputs)) {
  const match = file.match(/^(.*node_modules\/(?:@[^/]+\/)?[^/]+)\//);
  if (match) packages.add(match[1]);
}

// A package that ships no license file is credited by the license and author its package.json declares.
function declared(manifest) {
  if (typeof manifest.license !== 'string') return undefined;
  const author = typeof manifest.author === 'string' ? manifest.author : manifest.author?.name;
  return 'License: ' + manifest.license + (author ? '\nCopyright (c) ' + author : '');
}

for (const folder of [...packages].sort()) {
  const manifest = JSON.parse(readFileSync(join(folder, 'package.json'), 'utf8'));
  const license = ['LICENSE', 'LICENSE.md', 'LICENSE.txt', 'license']
    .map(path => join(folder, path))
    .find(existsSync);
  const text = license ? readFileSync(license, 'utf8') : declared(manifest);
  if (!text) throw new Error('Missing license for ' + manifest.name);
  process.stdout.write('\n/*! ' + manifest.name + '\n' + text.replaceAll('*/', '* /') + '\n*/\n');
}
JS

if [[ "${1:-}" == '--check' ]]; then
  cmp worker.bundle "${scratch}/worker.mjs"
else
  mv -- "${scratch}/worker.mjs" worker.bundle
fi
