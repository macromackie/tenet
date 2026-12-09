#!/usr/bin/env bash
# Install bubblewrap with a working --size option for bounded writable tmpfs sandboxes.
set -euo pipefail

bwrap_ready=false
bwrap_installed=false

check_bwrap_ready() {
  local geometry block_size blocks
  bwrap_ready=false
bwrap_installed=false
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

install_pinned_bwrap_deb() {
  local codename arch url expected_sha deb actual_sha
  bwrap_installed=false
  if [[ ! -r /etc/os-release ]] || ! command -v dpkg > /dev/null 2>&1 || ! command -v curl > /dev/null 2>&1; then
    return 0
  fi
  codename="$(awk -F= '$1 == "VERSION_CODENAME" { gsub(/"/, "", $2); print $2 }' /etc/os-release)"
  if [[ "${codename}" != "noble" ]]; then
    return 0
  fi
  arch="$(dpkg --print-architecture)"
  case "${arch}" in
    amd64)
      url="https://archive.ubuntu.com/ubuntu/pool/main/b/bubblewrap/bubblewrap_0.9.0-1ubuntu0.3_amd64.deb"
      expected_sha="2461f1beee9cb04c8942739fe1a2b37e7b7c2a3d518f0779dc75f9245baa3094"
      ;;
    arm64)
      url="https://ports.ubuntu.com/ubuntu-ports/pool/main/b/bubblewrap/bubblewrap_0.9.0-1ubuntu0.3_arm64.deb"
      expected_sha="dce3a2e5f0302eab717a64fe9c9411fe2d40469e2a7946e0f2ce1420a61025c3"
      ;;
    *)
      return 0
      ;;
  esac
  deb="$(mktemp /tmp/bubblewrap.XXXXXX.deb)"
  if ! curl --fail --silent --show-error --location --proto '=https' --proto-redir '=https' --max-time 15 \
    "${url}" --output "${deb}"; then
    rm -f -- "${deb}"
    return 0
  fi
  actual_sha="$(sha256sum "${deb}" | awk '{print $1}')"
  if [[ "${actual_sha}" != "${expected_sha}" ]]; then
    printf 'bubblewrap .deb checksum mismatch: expected %s, got %s\n' "${expected_sha}" "${actual_sha}" >&2
    rm -f -- "${deb}"
    return 0
  fi
  if ! sudo dpkg -i "${deb}"; then
    rm -f -- "${deb}"
    return 0
  fi
  rm -f -- "${deb}"
  bwrap_installed=true
}

if [[ -f /proc/sys/kernel/apparmor_restrict_unprivileged_userns ]] \
  && [[ "$(< /proc/sys/kernel/apparmor_restrict_unprivileged_userns)" != "0" ]]; then
  sudo sysctl -w kernel.apparmor_restrict_unprivileged_userns=0
fi

check_bwrap_ready
if [[ "${bwrap_ready}" != "true" ]]; then
  install_pinned_bwrap_deb
  if [[ "${bwrap_installed}" != "true" ]]; then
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
fi

/usr/bin/bwrap --version
geometry="$(/usr/bin/bwrap --unshare-all --new-session --die-with-parent --clearenv --cap-drop ALL \
  --ro-bind / / --proc /proc --dev /dev --size 67108864 --tmpfs /tmp -- \
  /usr/bin/prlimit --cpu=8 --as=1600000000 --nproc=64 --fsize=33554432 --nofile=128 --core=0 -- \
  /usr/bin/stat -f --format='%S %b' /tmp)"
read -r block_size blocks <<< "${geometry}"
((block_size * blocks == 67108864))
