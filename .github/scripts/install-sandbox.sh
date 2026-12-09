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

if [[ -f /proc/sys/kernel/apparmor_restrict_unprivileged_userns ]] \
  && [[ "$(< /proc/sys/kernel/apparmor_restrict_unprivileged_userns)" != "0" ]]; then
  sudo sysctl -w kernel.apparmor_restrict_unprivileged_userns=0
fi

check_bwrap_ready
if [[ "${bwrap_ready}" != "true" ]]; then
  if [[ -f /etc/apt/sources.list.d/ubuntu.sources ]]; then
    sudo apt-get update -qq \
      -o Dir::Etc::sourcelist="sources.list.d/ubuntu.sources" \
      -o Dir::Etc::sourceparts="-" \
      -o APT::Get::List-Cleanup="0"
  else
    sudo apt-get update -qq
  fi
  sudo apt-get install --no-install-recommends -y bubblewrap
fi

/usr/bin/bwrap --version
geometry="$(/usr/bin/bwrap --unshare-all --new-session --die-with-parent --clearenv --cap-drop ALL \
  --ro-bind / / --proc /proc --dev /dev --size 67108864 --tmpfs /tmp -- \
  /usr/bin/prlimit --cpu=8 --as=1600000000 --nproc=64 --fsize=33554432 --nofile=128 --core=0 -- \
  /usr/bin/stat -f --format='%S %b' /tmp)"
read -r block_size blocks <<< "${geometry}"
((block_size * blocks == 67108864))
