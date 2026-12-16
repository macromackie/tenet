#!/bin/sh
set -eu

version=0.9.0-1ubuntu0.3
arch=$(dpkg --print-architecture)
case "$arch" in
  amd64)
    mirror=https://security.ubuntu.com/ubuntu
    package=2461f1beee9cb04c8942739fe1a2b37e7b7c2a3d518f0779dc75f9245baa3094
    binary=e318903862396f96de3df57264e0158682b952fd3fb53ac23d876413e7b30f71
    ;;
  arm64)
    mirror=https://ports.ubuntu.com/ubuntu-ports
    package=dce3a2e5f0302eab717a64fe9c9411fe2d40469e2a7946e0f2ce1420a61025c3
    binary=cd6b143283b464baf078ab09ca19dadc5bcc2423b833c4f9dd7e83f9ba1b640b
    ;;
  *) echo "Unsupported bubblewrap architecture $arch" >&2; exit 1 ;;
esac

verify() {
  printf '%s  %s\n' "$1" "$2" | sha256sum --check --status
}

if ! test -x /usr/bin/bwrap || ! verify "$binary" /usr/bin/bwrap; then
  stage=$(mktemp -d "$RUNNER_TEMP/bubblewrap.XXXXXXXX")
  trap 'rm -rf "$stage"' EXIT
  curl --fail --silent --show-error --retry 3 -o "$stage/package.deb" \
    "$mirror/pool/main/b/bubblewrap/bubblewrap_${version}_${arch}.deb"
  verify "$package" "$stage/package.deb"
  dpkg-deb -x "$stage/package.deb" "$stage/root"
  verify "$binary" "$stage/root/usr/bin/bwrap"
  sudo install -m 0755 "$stage/root/usr/bin/bwrap" /usr/bin/bwrap
fi
verify "$binary" /usr/bin/bwrap
sudo sysctl -w kernel.apparmor_restrict_unprivileged_userns=0
/usr/bin/bwrap --unshare-all --ro-bind / / --proc /proc --dev /dev -- /bin/true
