#!/bin/bash
# Pull a verified Pi snapshot over SSH and store it encrypted on this Mac.
set -euo pipefail
umask 077
destination=${1:?Pass the backup directory}
host=${2:?Pass the Pi SSH alias}
openssl_bin=${3:?Pass the OpenSSL executable path}
cert="$destination/recipient.pem"
[[ -r "$cert" ]]
mkdir -p "$destination/snapshots"

ssh_pi=(/usr/bin/ssh -o BatchMode=yes -o StrictHostKeyChecking=yes -o ConnectTimeout=15 "$host")
snapshot=$("${ssh_pi[@]}" 'sudo -n find /var/lib/habibi-intelligence/backups -maxdepth 1 -type f -name "workspace-*.sqlite" -mmin -2160 -printf "%f\n" | LC_ALL=C sort | tail -n 1')
[[ "$snapshot" =~ ^workspace-[0-9]{8}T[0-9]{6}Z\.sqlite$ ]] || { echo "No recent verified Pi snapshot is available." >&2; exit 1; }
output="$destination/snapshots/$snapshot.cms"
if [[ ! -f "$output" ]]; then
  pending=$(mktemp "$destination/snapshots/.snapshot.XXXXXX")
  trap 'rm -f "$pending"' EXIT
  "${ssh_pi[@]}" "sudo -n cat /var/lib/habibi-intelligence/backups/$snapshot" |
    "$openssl_bin" cms -encrypt -binary -stream -aes-256-gcm -outform DER -out "$pending" "$cert"
  ln "$pending" "$output" || [[ -f "$output" ]]
fi
find "$destination/snapshots" -maxdepth 1 -type f -name 'workspace-*.sqlite.cms' -mtime +13 -delete
printf 'Encrypted backup available: %s\n' "$snapshot"
