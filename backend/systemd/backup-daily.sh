#!/bin/sh
set -eu
umask 077
database=/var/lib/habibi-intelligence/workspace.sqlite
directory=/var/lib/habibi-intelligence/backups
mkdir -p "$directory"
find "$directory" -type f -name 'workspace-*.sqlite' -mtime +13 -delete
stamp=$(date -u +%Y%m%dT%H%M%SZ)
/opt/habibi-intelligence/runtime/bin/node /opt/habibi-intelligence/backend/backup.mjs backup "$database" "$directory/workspace-$stamp.sqlite"
