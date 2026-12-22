// Connects Google Cross-Account Protection to Habibi Intelligence.
//   node scripts/google-risc.mjs setup  --project YOUR_PROJECT_ID
//   node scripts/google-risc.mjs status|verify|pause|resume --project YOUR_PROJECT_ID
// Uses your own gcloud sign-in and a short-lived, impersonated token. It never creates or downloads a service account key,
// never accepts terms, and never enables an API or billing.
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createInterface } from 'node:readline/promises';
import { pathToFileURL } from 'node:url';
import { RISC_EVENTS, RISC_PATH } from '../src/risc-contract.ts';

const SITE = 'https://intelligence.habibiland.org';
const RECEIVER = SITE + RISC_PATH;
const API = 'https://risc.googleapis.com/v1beta/';
const PUSH = 'https://schemas.openid.net/secevent/risc/delivery-method/push';
const ROLE = 'roles/riscconfigs.admin';
const ACCOUNT_ID = 'habibi-risc-config';
const SCOPES = ['risc.configuration.readwrite', 'risc.status.readwrite', 'risc.verify'].map((name) => 'https://www.googleapis.com/auth/' + name);
const COMMANDS = ['setup', 'status', 'verify', 'pause', 'resume'];

function runGcloud(args) {
  const { status, stdout, stderr, error } = spawnSync('gcloud', [...args, '--quiet'], { encoding: 'utf8' });
  if (error?.code === 'ENOENT') throw new Error('Install the Google Cloud CLI first: https://cloud.google.com/sdk/docs/install');
  if (status !== 0) throw new Error((stderr || 'gcloud failed').trim());
  return stdout.trim();
}

/** Turns Google's documented error codes into something to act on. */
export function explain(status, body) {
  const detail = body?.error?.message ?? 'No details from Google';
  const hint = {
    401: 'The access token was refused. Run gcloud auth login and try again.',
    403: 'Check that the RISC API is enabled, habibiland.org is an authorised domain, and this project holds the web client. A new role can also take a few minutes to work.',
    404: 'This project has no RISC stream yet. Run setup first.',
  }[status];
  return `Google returned ${status}: ${detail}${hint ? '\n' + hint : ''}`;
}

export async function main(argv, { gcloud = runGcloud, request = fetch, log = console.log, confirm = ask, wait = pause } = {}) {
  const [command] = argv;
  const project = argv[argv.indexOf('--project') + 1];
  if (!COMMANDS.includes(command) || !argv.includes('--project') || !/^[a-z][a-z0-9-]{4,28}[a-z0-9]$/u.test(project ?? '')) {
    throw new Error(`Usage: node scripts/google-risc.mjs ${COMMANDS.join('|')} --project YOUR_PROJECT_ID`);
  }
  const serviceAccount = `${ACCOUNT_ID}@${project}.iam.gserviceaccount.com`;

  if (command === 'setup') {
    const person = gcloud(['config', 'get-value', 'account']);
    if (!/^[^@\s]+@[^@\s]+$/u.test(person)) throw new Error('Sign in first: gcloud auth login');
    // The client ID starts with its project's number. A stream in any other project would never receive events for this app.
    const page = await (await request(SITE + '/login', { signal: AbortSignal.timeout(15_000) })).text();
    const clientProject = /data-client-id="(\d+)-/u.exec(page)?.[1];
    const number = gcloud(['projects', 'describe', project, '--format=value(projectNumber)']);
    if (!clientProject) throw new Error('The live sign-in page did not show its Google client ID. Check that the site is up.');
    if (clientProject !== number) throw new Error(`${project} isn't the project behind Habibi Intelligence sign-in. Choose the project with number ${clientProject}.`);
    if (!gcloud(['services', 'list', '--enabled', '--project', project, '--filter=config.name=risc.googleapis.com', '--format=value(config.name)'])) {
      throw new Error(`Read the terms and enable the RISC API yourself first: https://console.cloud.google.com/apis/library/risc.googleapis.com?project=${project}`);
    }
    // Checked before registering, so Google is never pointed at an address that can't answer.
    const probe = await request(RECEIVER, { method: 'POST', body: 'not-a-token', signal: AbortSignal.timeout(15_000) });
    if (probe.status !== 400) throw new Error(`The receiver isn't live yet (it answered ${probe.status}, expected 400). Release it before running setup.`);

    log(`This will, in ${project}:
  - create the service account ${serviceAccount}, with no key
  - give it only the RISC Configuration Admin role
  - let ${person} request short-lived tokens for it
  - send Google's security events to ${RECEIVER}`);
    if (!await confirm('Continue? Type yes: ')) { log('Nothing was changed.'); return; }

    const existing = gcloud(['iam', 'service-accounts', 'list', '--project', project, `--filter=email=${serviceAccount}`, '--format=value(email)']);
    if (!existing) {
      gcloud(['iam', 'service-accounts', 'create', ACCOUNT_ID, '--project', project, '--display-name=Habibi Intelligence RISC configuration']);
    }
    await retry(() => gcloud(['projects', 'add-iam-policy-binding', project, `--member=serviceAccount:${serviceAccount}`, `--role=${ROLE}`, '--condition=None', '--format=none']));
    await retry(() => gcloud(['iam', 'service-accounts', 'add-iam-policy-binding', serviceAccount, '--project', project,
      `--member=user:${person}`, '--role=roles/iam.serviceAccountTokenCreator', '--condition=None', '--format=none']));
  }

  async function retry(run, attempts = 8) {
    for (let attempt = 1; ; attempt += 1) {
      try { return await run(); } catch (error) {
        // A disabled API stays disabled, so waiting wouldn't help. The message says which one.
        if (attempt >= attempts || /SERVICE_DISABLED|has not been used|it is disabled/u.test(error.message)) throw error;
        if (attempt === 1) log('Waiting for Google Cloud to apply the new permissions…');
        await wait(15_000);
      }
    }
  }
  const attempts = command === 'setup' ? 8 : 1;
  const token = await retry(() => gcloud(['auth', 'print-access-token', `--impersonate-service-account=${serviceAccount}`, `--scopes=${SCOPES.join(',')}`]), attempts);

  async function risc(path, body) {
    const response = await request(API + path, {
      method: body ? 'POST' : 'GET', signal: AbortSignal.timeout(20_000),
      headers: { Authorization: `Bearer ${token}`, ...(body && { 'Content-Type': 'application/json' }) },
      ...(body && { body: JSON.stringify(body) }),
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(explain(response.status, result));
    return result;
  }
  const sendTest = async () => {
    await risc('stream:verify', { state: 'habibi-' + randomUUID() });
    log('Google accepted the test request. Within a few minutes, Settings → Admin → Cross-Account Protection should say Connected.');
  };

  if (command === 'setup') {
    await retry(() => risc('stream:update', { delivery: { delivery_method: PUSH, url: RECEIVER }, events_requested: Object.keys(RISC_EVENTS) }), attempts);
    await risc('stream/status:update', { status: 'enabled' });
    log('The event stream is registered.');
  }
  if (command === 'verify') return sendTest();
  if (command === 'pause' || command === 'resume') {
    await risc('stream/status:update', { status: command === 'pause' ? 'disabled' : 'enabled' });
    log(command === 'pause' ? 'Paused. Google doesn’t keep events that happen while the stream is paused.' : 'Resumed. Run verify to confirm delivery.');
    return;
  }
  const stream = await risc('stream');
  const { status } = await risc('stream/status');
  const missing = Object.keys(RISC_EVENTS).filter((uri) => !stream.events_requested?.includes(uri));
  log(`Stream: ${status}\nReceiver: ${stream.delivery?.url ?? 'none'}\nEvents: ${Object.keys(RISC_EVENTS).length - missing.length} of ${Object.keys(RISC_EVENTS).length} requested`);
  if (status !== 'enabled' || stream.delivery?.url !== RECEIVER || missing.length) {
    throw new Error('The stream doesn’t match what Habibi Intelligence needs. Run setup again.');
  }
  if (command === 'setup') await sendTest();
}

const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
async function ask(question) {
  const prompt = createInterface({ input: process.stdin, output: process.stdout });
  try { return (await prompt.question(question)).trim().toLowerCase() === 'yes'; } finally { prompt.close(); }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2)).catch((error) => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
