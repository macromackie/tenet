#!/usr/bin/env bash
# Install bubblewrap with a working --size option for bounded writable tmpfs sandboxes.
set -euo pipefail

bwrap_ready=false

check_bwrap_ready() {
  local geometry block_size blocks
  bwrap_ready=false
  if [[ ! -x /usr/bin/bwrap ]]; then
    return 0
  fi
  if ! geometry="$(/usr/bin/bwrap --unshare-all --new-session --die-with-parent --clearenv --cap-drop ALL \
    --ro-bind / / --proc /proc --dev /dev --size 67108864 --tmpfs /tmp -- \
    /usr/bin/prlimit --cpu=8 --as=1600000000 --nproc=64 --fsize=33554432 --nofile=128 --core=0 -- \
    /usr/bin/stat -f --format='%S %b' /tmp 2> /dev/null)"; then
    return 0
  fi
  if ! read -r block_size blocks <<< "${geometry}"; then
    return 0
  fi
  if ((block_size * blocks == 67108864)); then
    bwrap_ready=true
  fi
}

build_bwrap_from_source() (
  local version=0.12.0
  local digest=9760d007363e3abba7c747489910f9f82d9fca53ba3bd3282e396fa3c97a3314
  local scratch archive
  scratch="$(mktemp -d)"
  trap 'rm -rf -- "${scratch}"' EXIT
  archive="bubblewrap-${version}.tar.xz"
  sudo apt-get install --no-install-recommends -y libcap-dev meson ninja-build
  curl --fail --silent --show-error --location --proto '=https' --proto-redir '=https' \
    "https://github.com/containers/bubblewrap/releases/download/v${version}/${archive}" \
    --output "${scratch}/${archive}"
  cd "${scratch}"
  printf '%s  %s\n' "${digest}" "${archive}" | sha256sum --check --strict
  tar -xf "${archive}"
  meson setup build "bubblewrap-${version}" -Dtests=false -Dman=disabled -Dselinux=disabled
  meson compile -C build
  sudo install -m 0755 build/bwrap /usr/bin/bwrap
)

if [[ -f /proc/sys/kernel/apparmor_restrict_unprivileged_userns ]] \
  && [[ "$(< /proc/sys/kernel/apparmor_restrict_unprivileged_userns)" != "0" ]]; then
  sudo sysctl -w kernel.apparmor_restrict_unprivileged_userns=0
fi

check_bwrap_ready
if [[ "${bwrap_ready}" != "true" ]]; then
  sudo apt-get update -qq
  sudo apt-get install --no-install-recommends -y bubblewrap
  check_bwrap_ready
  if [[ "${bwrap_ready}" != "true" ]]; then
    build_bwrap_from_source
  fi
fi

/usr/bin/bwrap --version
geometry="$(/usr/bin/bwrap --unshare-all --new-session --die-with-parent --clearenv --cap-drop ALL \
  --ro-bind / / --proc /proc --dev /dev --size 67108864 --tmpfs /tmp -- \
  /usr/bin/prlimit --cpu=8 --as=1600000000 --nproc=64 --fsize=33554432 --nofile=128 --core=0 -- \
  /usr/bin/stat -f --format='%S %b' /tmp)"
read -r block_size blocks <<< "${geometry}"
((block_size * blocks == 67108864))
