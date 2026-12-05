# Deploy Advanced Account Security

Run these from Terminal on the Mac that can connect with `ssh pi`. The production Pi was verified on schema 7 with Node 24.23.0. This upgrade moves the database to schema 8. Use a quiet time for the brief restart in step 2. Existing accounts keep their 2FA setting off.

## 1. Stage the Pi release and rehearse the migration

This runs the migration against a private copy while the live service continues running. The command prints the release commit and staging location for step 2.

```bash
(
  set -eu
  set -o pipefail
  cd "$HOME/Documents/Developer/Habibi Intelligence"
  git fetch origin main
  release=$(git rev-parse origin/main)
  git cat-file -e "$release:backend/schema-v8.sql"
  stage=$(ssh pi 'sudo -n mktemp -d /opt/habibi-intelligence/.mfa-v8.XXXXXX')
  [[ "$stage" =~ ^/opt/habibi-intelligence/\.mfa-v8\.[a-zA-Z0-9]+$ ]]
  git archive "$release" backend src/google-contract.ts src/workspace-contract.ts src/gemma-relay-contract.ts package.json package-lock.json |
    ssh pi "sudo -n tar -xf - -C '$stage'"
  ssh pi "sudo -n bash -s -- '$stage'" <<'PI'
set -euo pipefail
umask 077
stage=$1
root=/opt/habibi-intelligence
export PATH="$root/runtime/bin:$PATH"
cd "$stage"
(umask 022; npm ci --omit=dev --ignore-scripts --no-audit --no-fund)
node backend/backup.mjs backup /var/lib/habibi-intelligence/workspace.sqlite rehearsal.sqlite
node --input-type=module - <<'NODE'
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { openWorkspace } from './backend/storage.mjs';
const previous = new DatabaseSync('rehearsal.sqlite', { readOnly: true });
assert.equal(previous.prepare('PRAGMA user_version').get().user_version, 7);
const count = (db, table) => db.prepare(`SELECT count(*) AS n FROM ${table}`).get().n;
const tables = ['google_accounts', 'conversations', 'messages'];
const totals = tables.map(table => count(previous, table));
previous.close();
const updated = openWorkspace('rehearsal.sqlite');
assert.equal(updated.prepare('PRAGMA user_version').get().user_version, 8);
assert.equal(updated.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
assert.equal(updated.prepare('PRAGMA foreign_key_check').get(), undefined);
assert.deepEqual(tables.map(table => count(updated, table)), totals);
updated.close();
console.log('Rehearsal passed. Account, conversation and message counts match.');
NODE
unlink rehearsal.sqlite
touch rehearsal-passed
PI
  (umask 077; printf '%s\n' "$stage" > "${TMPDIR:-/tmp}/habibi-2fa-stage")
  printf 'Staged commit %s at %s\n' "$release" "$stage"
)
```

## 2. Back up the live database and switch the Pi service

Use the same Mac and run this after the rehearsal passes. The app upgrades the database when the service starts. This keeps the existing environment file, `HI_USAGE_KEY`, runtime and Tunnel. It retains the old code and a verified database in the printed rollback directory. An automatic rollback during this command restores the old app and database. The restored snapshot requires a new Google sign-in.

```bash
(
  set -eu
  stage=$(cat "${TMPDIR:-/tmp}/habibi-2fa-stage")
  [[ "$stage" =~ ^/opt/habibi-intelligence/\.mfa-v8\.[a-zA-Z0-9]+$ ]]
  ssh pi "sudo -n bash -s -- '$stage'" <<'PI'
set -euo pipefail
umask 077
stage=$1
root=/opt/habibi-intelligence
node="$root/runtime/bin/node"
db=/var/lib/habibi-intelligence/workspace.sqlite
service=habibi-intelligence
test -f "$stage/rehearsal-passed"
items=(backend src node_modules package.json package-lock.json)
for item in "${items[@]}"; do
  test -e "$root/$item"
  test -e "$stage/$item"
  chown -R root:root "$stage/$item"
done
rollback=$(mktemp -d /var/lib/habibi-intelligence/.mfa-v8-rollback.XXXXXX)
restore_db=0
recover() {
  local result=$?
  if [[ "$result" -eq 0 ]]; then return; fi
  trap - EXIT
  printf 'Cutover failed. Recovering from %s\n' "$rollback" >&2
  systemctl stop "$service" || true
  mkdir "$rollback/failed"
  for item in "${items[@]}"; do
    if [[ -e "$rollback/$item" ]]; then
      if [[ -e "$root/$item" ]]; then mv "$root/$item" "$rollback/failed/$item"; fi
      mv "$rollback/$item" "$root/$item"
    fi
  done
  if [[ "$restore_db" -eq 1 ]]; then
    for path in "$db" "$db-wal" "$db-shm"; do
      if [[ -e "$path" ]]; then mv "$path" "$rollback/failed/"; fi
    done
    install -m 0600 -o habibi-intelligence -g habibi-intelligence "$rollback/before.sqlite" "$db"
  fi
  systemctl start "$service"
  exit "$result"
}
trap recover EXIT
systemctl stop "$service"
"$node" --input-type=module - "$db" <<'NODE'
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
const db = new DatabaseSync(process.argv[2], { readOnly: true });
assert.equal(db.prepare('PRAGMA user_version').get().user_version, 7);
db.close();
NODE
"$node" "$stage/backend/backup.mjs" backup "$db" "$rollback/before.sqlite"
for item in "${items[@]}"; do
  mv "$root/$item" "$rollback/$item"
  mv "$stage/$item" "$root/$item"
done
restore_db=1
systemctl start "$service"
ready=0
for attempt in {1..25}; do
  status=$(curl --max-time 2 -s -o /dev/null -w '%{http_code}' http://127.0.0.1:8788/auth/session || true)
  if [[ "$status" == 401 ]] && systemctl is-active --quiet "$service"; then ready=1; break; fi
  sleep 1
done
test "$ready" -eq 1
"$node" --input-type=module - "$db" <<'NODE'
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
const db = new DatabaseSync(process.argv[2], { readOnly: true });
assert.equal(db.prepare('PRAGMA user_version').get().user_version, 8);
assert.equal(db.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
assert.equal(db.prepare('PRAGMA foreign_key_check').get(), undefined);
db.close();
NODE
systemctl is-active "$service" habibi-intelligence-tunnel habibi-intelligence-backup.timer
trap - EXIT
printf 'Pi ready on schema 8. Keep this rollback directory private: %s\n' "$rollback"
PI
)
```

## 3. Check the Worker and your account

Wait for **Workers Builds** to finish for the pushed commit. Then run `curl -sS -o /dev/null -w '%{http_code}\n' https://intelligence.habibiland.org/two-factor`. A **303** while signed out confirms the updated Worker serves the new route and redirects to sign-in. A **404** means the route is still missing.

If Workers Builds fails or stays on an older release, open **Workers & Pages → habibi-intelligence → Deployments** to inspect the build. If you deploy with Wrangler from the Mac, use the same checked-out release and build into a fresh assets directory.

```bash
npm ci &&
  worker_assets=$(mktemp -d /tmp/habibi-2fa-worker.XXXXXX) &&
  npm run build -- --outDir "$worker_assets" &&
  npx --yes wrangler@4 versions upload --name habibi-intelligence --keep-vars --assets "$worker_assets"
```

Copy the returned version ID into `npx --yes wrangler@4 versions deploy 'VERSION_ID@100%' --name habibi-intelligence --yes`. This preserves the existing runtime bindings. The Pi rollout needs no new Cloudflare secrets.

Open Habibi Intelligence, sign in with Google, and go to **Tech Kidz settings → Security**. Confirm Advanced Account Security starts off. Set up an authenticator, save the recovery codes privately, and enter a six-digit code to enable it. Sign out, then sign back in with Google. Verify the code screen appears before the workspace opens. Wait for the next authenticator code if the code used for setup is still showing. Verify that your chats open after you enter the new code.
