# Google Cross-Account Protection

Google sends Habibi Intelligence a signed message when something serious happens to a linked Google Account. This is Google's Cross-Account Protection service, also called RISC. Google's documentation: https://developers.google.com/identity/protocols/risc

## How it works

1. Google sends a signed token to `https://intelligence.habibiland.org/api/security/risc`.
2. The Worker (`functions/_risc.ts`) checks the method, size, shape and rate, then passes the token to the Pi with the existing Access credentials.
3. The Pi (`backend/risc.mjs`) checks the signature against Google's published keys, then the issuer, audience and required claims. Nothing in the token is used before that.
4. The event is recorded and acted on in one database transaction. A repeated event ID is accepted and ignored.

| Event | What happens |
|---|---|
| Sessions revoked | Every session that began before the event ends, on all devices |
| Tokens revoked (includes the member removing the app in their Google Account) | Same as above |
| Single token revoked | Recorded. The workspace stores no Google refresh tokens |
| Account disabled, hijacking | Sessions end and Google sign-in is paused |
| Account disabled, bulk account | Flagged for the administrator in Settings → Access |
| Account disabled, no reason | New Google sign-ins are paused. Current sessions continue, which is what Google suggests |
| Account enabled | Google sign-in is allowed again |
| Credential change required | The member sees advice in Settings → Security, and a security notification if they turned those on |
| Verification | Updates the connection status |

Accounts are matched by Google's permanent `sub` ID, never by email. Events never delete chats, files, memories or settings. Guest Workspace isn't affected. Events can arrive late or out of order, so the newest account state wins and a session that began after the event is kept.

Responses: 202 accepted, 400 rejected, 429 rate limited, and 503 when the Pi, the Tunnel or Google's keys can't be reached. Google retries only a limited number of times, so an event can be lost in a long outage.

## Release

Release the Pi first, then the Worker. The old Worker works with the new Pi. This moves the database from schema 19 to 20, and nothing needs a new secret or package.

### 1. Stage and rehearse on the Pi

Run from the Mac checkout. The live service keeps running.

```bash
(
  set -eu
  set -o pipefail
  git fetch origin main
  release=$(git rev-parse origin/main)
  git cat-file -e "$release:backend/schema-v20.sql"
  stage=$(ssh pi 'sudo -n mktemp -d /opt/habibi-intelligence/.risc-v20.XXXXXX')
  [[ "$stage" =~ ^/opt/habibi-intelligence/\.risc-v20\.[a-zA-Z0-9]+$ ]]
  git archive "$release" backend src package.json package-lock.json | ssh pi "sudo -n tar -xf - -C '$stage'"
  ssh pi "sudo -n bash -s -- '$stage'" <<'PI'
set -euo pipefail
umask 077
root=/opt/habibi-intelligence
export PATH="$root/runtime/bin:$PATH"
cd "$1"
cmp package-lock.json "$root/package-lock.json"
ln -s "$root/node_modules" node_modules
node backend/backup.mjs backup /var/lib/habibi-intelligence/workspace.sqlite rehearsal.sqlite
node --input-type=module - <<'NODE'
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { openWorkspace } from './backend/storage.mjs';
const tables = ['google_accounts', 'conversations', 'messages'];
const state = (db) => ({
  version: db.prepare('PRAGMA user_version').get().user_version,
  integrity: db.prepare('PRAGMA integrity_check').get().integrity_check,
  broken: db.prepare('PRAGMA foreign_key_check').all().length,
  totals: tables.map((table) => db.prepare(`SELECT count(*) AS n FROM ${table}`).get().n),
});
const read = () => { const db = new DatabaseSync('rehearsal.sqlite'); try { return state(db); } finally { db.close(); } };
const before = read();
assert.equal(before.version, 19);
openWorkspace('rehearsal.sqlite').close();
assert.deepEqual(read(), { ...before, version: 20 });
const db = new DatabaseSync('rehearsal.sqlite');
db.exec(readFileSync('backend/rollback-v20.sql', 'utf8'));
db.close();
assert.deepEqual(read(), before);
console.log('Rehearsal passed, including the rollback.');
NODE
rm -f rehearsal.sqlite rehearsal.sqlite-wal rehearsal.sqlite-shm node_modules
touch rehearsal-passed
PI
  printf 'Staged %s at %s\n' "$release" "$stage"
)
```

### 2. Switch the Pi

Replace `STAGE` with the printed path. If a check fails, the script puts the old code and schema back by itself.

```bash
ssh pi "sudo -n bash -s -- 'STAGE'" <<'PI'
set -euo pipefail
umask 077
stage=$1
root=/opt/habibi-intelligence
node="$root/runtime/bin/node"
db=/var/lib/habibi-intelligence/workspace.sqlite
service=habibi-intelligence
test -f "$stage/rehearsal-passed"
rollback=$(mktemp -d /var/lib/habibi-intelligence/.risc-v20-rollback.XXXXXX)
cp -a "$root/backend" "$root/src" "$rollback/"
chown -R --reference="$root/backend" "$stage/backend" "$stage/src"
chmod -R u=rwX,go=rX "$stage/backend" "$stage/src"
schema() { "$node" -e "const {DatabaseSync}=require('node:sqlite');const d=new DatabaseSync('$db');console.log(d.prepare('PRAGMA user_version').get().user_version)"; }
recover() {
  result=$?
  if [[ "$result" -eq 0 ]]; then return; fi
  trap - EXIT
  systemctl stop "$service" || true
  if [[ "$(schema)" == 20 ]]; then
    "$node" -e "const {DatabaseSync}=require('node:sqlite');new DatabaseSync('$db').exec(require('node:fs').readFileSync('$rollback/rollback-v20.sql','utf8'))"
  fi
  rm -rf "$root/backend" "$root/src"
  cp -a "$rollback/backend" "$rollback/src" "$root/"
  systemctl start "$service"
  echo "The switch failed. The previous release is back." >&2
  exit "$result"
}
cp "$stage/backend/rollback-v20.sql" "$rollback/"
trap recover EXIT
systemctl stop "$service"
test "$(schema)" == 19
"$node" "$root/backend/backup.mjs" backup "$db" "$rollback/before.sqlite"
rm -rf "$root/backend" "$root/src"
mv "$stage/backend" "$stage/src" "$root/"
systemctl start "$service"
ready=0
for attempt in {1..25}; do
  status=$(curl --max-time 2 -s -o /dev/null -w '%{http_code}' http://127.0.0.1:8788/auth/session || true)
  if [[ "$status" == 401 ]] && systemctl is-active --quiet "$service"; then ready=1; break; fi
  sleep 1
done
test "$ready" -eq 1
test "$(schema)" == 20
trap - EXIT
printf 'Pi ready on schema 20. Keep this folder private: %s\n' "$rollback"
PI
```

### 3. Release the Worker

Follow the usual manual release. `wrangler.jsonc` adds one rate limit binding, `HI_RISC_RATE`, which is included in the Workers Free plan. Then check:

```bash
curl -s -o /dev/null -w '%{http_code}\n' -X POST -d not-a-token https://intelligence.habibiland.org/api/security/risc   # 400
curl -s -o /dev/null -w '%{http_code}\n' https://intelligence.habibiland.org/api/security/risc                         # 405
```

## Google Cloud setup

Do this after the release. Use the Google Cloud project that already holds the Habibi Intelligence web client.

1. Read the terms, then enable the RISC API: https://console.cloud.google.com/apis/library/risc.googleapis.com
2. Enable the IAM Service Account Credentials API, which issues the short-lived token: https://console.cloud.google.com/apis/library/iamcredentials.googleapis.com
3. Check that `habibiland.org` is listed under **Authorised domains**: https://console.cloud.google.com/auth/branding
4. Install the Google Cloud CLI if `gcloud` isn't on the Mac: https://cloud.google.com/sdk/docs/install
5. In the Mac checkout, sign in with the Google Account that owns the project and run the setup:

```bash
gcloud auth login
node scripts/google-risc.mjs setup --project YOUR_PROJECT_ID
```

The script checks the project, API and receiver, shows what it will change, and waits for you to type `yes`. It creates one service account with the RISC Configuration Admin role and no key. It never enables an API, accepts terms or touches billing.

Within a few minutes, **Settings → Admin → Cross-Account Protection** should say **Connected**. If it doesn't, run `verify` again and look at **Rejected requests** in the same place.

| Command | Use |
|---|---|
| `status` | Shows whether the stream is on and points here |
| `verify` | Asks Google for another test event |
| `pause`, `resume` | Stops and restarts delivery. Events that happen while paused are lost |

Run `setup` again after changing the Google client ID.

## The badge

Google's help page says an app that takes part in Cross-Account Protection shows an icon in the member's Google Account: https://support.google.com/accounts/answer/112802. To check, open https://myaccount.google.com/linkedapps?filters=4, choose Habibi Intelligence and look for Cross-Account Protection. Google decides when it appears and publishes no timing or further criteria. Habibi Intelligence must never draw its own version.

## Day to day

- **Settings → Admin** shows the connection, totals for 30 days and rejected requests. **Needs checking** means nothing has arrived for 90 days. Run `verify`.
- Pi logs hold one line per event with its type and outcome, never a token or an identity.
- A member who has recovered their Google Account but is still paused can be let in from **Settings → Access**. If the administrator is the one locked out, run `account-cli.mjs allow-google-sign-in EMAIL` on the Pi, in the same way as `bootstrap-admin` in `GOOGLE_ACCOUNTS.md`.
- Event records are kept for 90 days. Use them only for security, abuse prevention and session management, as Google's terms require: https://console.cloud.google.com/tos?id=risc

## Rollback

1. Run `node scripts/google-risc.mjs pause --project YOUR_PROJECT_ID`.
2. Deploy the previous Worker version.
3. On the Pi, stop the service, run `backend/rollback-v20.sql` against the database, put back `backend/` and `src/` from the rollback folder, and start the service. The older code refuses to open a schema 20 database, so the SQL step is needed. It removes only Cross-Account Protection records, and everything saved since the release is kept. It also lifts any pause Google had placed on an account.

To remove the Google side completely, delete the `habibi-risc-config` service account and disable the RISC API in the console.
